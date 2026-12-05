package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

type RequestPayload struct {
	Target string `json:"target"`
}

type PortFinding struct {
	Port    int    `json:"port"`
	Service string `json:"service"`
	Banner  string `json:"banner,omitempty"`
}

type HeaderAudit struct {
	URL           string            `json:"url"`
	StatusCode    int               `json:"status_code"`
	Server        string            `json:"server"`
	Grade         string            `json:"grade"`
	Score         int               `json:"score"`
	MaxScore      int               `json:"max_score"`
	Present       map[string]string `json:"present"`
	Missing       []string          `json:"missing"`
	Error         string            `json:"error,omitempty"`
}

type TlsAudit struct {
	Valid         bool     `json:"valid"`
	Version       string   `json:"version"`
	CipherSuite   string   `json:"cipher_suite"`
	Issuer        string   `json:"issuer"`
	Subject       string   `json:"subject"`
	ExpiresAt     string   `json:"expires_at"`
	DaysRemaining int      `json:"days_remaining"`
	SANs          []string `json:"sans"`
	Error         string   `json:"error,omitempty"`
}

type ProbeResult struct {
	Target      string        `json:"target"`
	ResolvedIP  string        `json:"resolved_ip"`
	OpenPorts   []PortFinding `json:"open_ports"`
	HeaderAudit HeaderAudit   `json:"header_audit"`
	TlsAudit    TlsAudit      `json:"tls_audit"`
}

type ResponseEnvelope struct {
	Ok    bool         `json:"ok"`
	Data  *ProbeResult `json:"data"`
	Error *string      `json:"error"`
}

var commonPorts = map[int]string{
	21:   "FTP",
	22:   "SSH",
	23:   "Telnet",
	25:   "SMTP",
	53:   "DNS",
	80:   "HTTP",
	110:  "POP3",
	143:  "IMAP",
	443:  "HTTPS",
	445:  "SMB",
	3306: "MySQL",
	3389: "RDP",
	5432: "PostgreSQL",
	6379: "Redis",
	8080: "HTTP-Alt",
	8443: "HTTPS-Alt",
}

var securityHeaders = []string{
	"Strict-Transport-Security",
	"Content-Security-Policy",
	"X-Frame-Options",
	"X-Content-Type-Options",
	"Referrer-Policy",
	"Permissions-Policy",
	"Cross-Origin-Opener-Policy",
}

var hostRegex = regexp.MustCompile(`^[a-zA-Z0-9.-]{1,253}$`)

func emit(ok bool, data *ProbeResult, errMsg string) {
	var errPtr *string
	if errMsg != "" {
		errPtr = &errMsg
	}
	out, _ := json.Marshal(ResponseEnvelope{
		Ok:    ok,
		Data:  data,
		Error: errPtr,
	})
	fmt.Println(string(out))
}

var cgnatCIDR = func() *net.IPNet {
	_, cidr, _ := net.ParseCIDR("100.64.0.0/10")
	return cidr
}()

func isPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if !ip.IsGlobalUnicast() || ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return false
	}
	if cgnatCIDR != nil && cgnatCIDR.Contains(ip) {
		return false
	}
	return true
}

func sanitizeTarget(raw string) string {
	t := strings.TrimSpace(strings.ToLower(raw))
	t = strings.TrimPrefix(t, "https://")
	t = strings.TrimPrefix(t, "http://")
	t = strings.Split(t, "/")[0]
	if strings.Count(t, ":") == 1 {
		t = strings.Split(t, ":")[0]
	}
	return t
}

func scanPortsConcurrent(ip string) []PortFinding {
	var wg sync.WaitGroup
	sem := make(chan struct{}, 16)
	resultsChan := make(chan PortFinding, len(commonPorts))

	for port, service := range commonPorts {
		wg.Add(1)
		go func(p int, svc string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			addr := net.JoinHostPort(ip, fmt.Sprintf("%d", p))
			conn, err := net.DialTimeout("tcp", addr, 1500*time.Millisecond)
			if err != nil {
				return
			}
			defer conn.Close()

			banner := ""
			if p == 21 || p == 22 || p == 25 || p == 110 || p == 143 {
				_ = conn.SetReadDeadline(time.Now().Add(600 * time.Millisecond))
				buf := make([]byte, 128)
				n, readErr := conn.Read(buf)
				if readErr == nil && n > 0 {
					clean := strings.Map(func(r rune) rune {
						if r >= 32 && r <= 126 {
							return r
						}
						return -1
					}, string(buf[:n]))
					banner = strings.TrimSpace(clean)
				}
			}

			resultsChan <- PortFinding{
				Port:    p,
				Service: svc,
				Banner:  banner,
			}
		}(port, service)
	}

	wg.Wait()
	close(resultsChan)

	var findings []PortFinding
	for f := range resultsChan {
		findings = append(findings, f)
	}
	sort.Slice(findings, func(i, j int) bool {
		return findings[i].Port < findings[j].Port
	})
	return findings
}

func safeDialContext(timeout time.Duration) func(ctx context.Context, network, addr string) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: timeout}
	return func(ctx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, err
		}
		ips, err := net.LookupIP(host)
		if err != nil || len(ips) == 0 {
			return nil, fmt.Errorf("DNS lookup failed for '%s'", host)
		}
		var chosen net.IP
		for _, ip := range ips {
			if !isPublicIP(ip) {
				return nil, fmt.Errorf("blocked connection to non-public IP: %s", ip.String())
			}
			if chosen == nil && ip.To4() != nil {
				chosen = ip
			}
		}
		if chosen == nil {
			chosen = ips[0]
		}
		return dialer.DialContext(ctx, network, net.JoinHostPort(chosen.String(), port))
	}
}

func auditHeaders(target string) HeaderAudit {
	transport := &http.Transport{
		DialContext: safeDialContext(4 * time.Second),
	}

	client := &http.Client{
		Timeout:   5 * time.Second,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return fmt.Errorf("stopped after 5 redirects")
			}
			host := req.URL.Hostname()
			ips, err := net.LookupIP(host)
			if err != nil || len(ips) == 0 {
				return fmt.Errorf("redirect target DNS lookup failed")
			}
			for _, ip := range ips {
				if !isPublicIP(ip) {
					return fmt.Errorf("redirect to private or reserved IP blocked")
				}
			}
			return nil
		},
	}

	urls := []string{"https://" + target, "http://" + target}
	var resp *http.Response
	var usedURL string
	var lastErr error

	for _, u := range urls {
		req, err := http.NewRequest("GET", u, nil)
		if err != nil {
			lastErr = err
			continue
		}
		req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36")
		r, err := client.Do(req)
		if err == nil {
			resp = r
			usedURL = r.Request.URL.String()
			break
		}
		lastErr = err
	}

	if resp == nil {
		errText := "Unreachable over HTTP/HTTPS"
		if lastErr != nil {
			errText = lastErr.Error()
		}
		return HeaderAudit{Error: errText}
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))

	present := make(map[string]string)
	var missing []string

	for _, h := range securityHeaders {
		val := resp.Header.Get(h)
		if val != "" {
			if len(val) > 90 {
				val = val[:87] + "..."
			}
			present[h] = val
		} else {
			missing = append(missing, h)
		}
	}

	score := len(present)
	maxScore := len(securityHeaders)
	grade := "F"
	switch {
	case score >= 6:
		grade = "A"
	case score == 5:
		grade = "B"
	case score >= 3:
		grade = "C"
	case score >= 1:
		grade = "D"
	}

	serverHdr := resp.Header.Get("Server")
	if serverHdr == "" {
		serverHdr = "Hidden / Not Advertised"
	}

	return HeaderAudit{
		URL:        usedURL,
		StatusCode: resp.StatusCode,
		Server:     serverHdr,
		Grade:      grade,
		Score:      score,
		MaxScore:   maxScore,
		Present:    present,
		Missing:    missing,
	}
}

func auditTLS(target string) TlsAudit {
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	conn, err := tls.DialWithDialer(dialer, "tcp", net.JoinHostPort(target, "443"), &tls.Config{
		ServerName: target,
	})
	if err != nil {
		return TlsAudit{Valid: false, Error: err.Error()}
	}
	defer conn.Close()

	state := conn.ConnectionState()
	if len(state.PeerCertificates) == 0 {
		return TlsAudit{Valid: false, Error: "No peer certificates returned"}
	}

	cert := state.PeerCertificates[0]
	daysLeft := int(time.Until(cert.NotAfter).Hours() / 24)

	versionMap := map[uint16]string{
		tls.VersionTLS10: "TLS 1.0 (Deprecated)",
		tls.VersionTLS11: "TLS 1.1 (Deprecated)",
		tls.VersionTLS12: "TLS 1.2",
		tls.VersionTLS13: "TLS 1.3",
	}
	ver := versionMap[state.Version]
	if ver == "" {
		ver = fmt.Sprintf("0x%x", state.Version)
	}

	sans := cert.DNSNames
	if len(sans) > 6 {
		sans = sans[:6]
	}

	issuer := cert.Issuer.CommonName
	if len(cert.Issuer.Organization) > 0 {
		issuer = fmt.Sprintf("%s (%s)", cert.Issuer.Organization[0], cert.Issuer.CommonName)
	}

	return TlsAudit{
		Valid:         true,
		Version:       ver,
		CipherSuite:   tls.CipherSuiteName(state.CipherSuite),
		Issuer:        issuer,
		Subject:       cert.Subject.CommonName,
		ExpiresAt:     cert.NotAfter.UTC().Format("2006-01-02"),
		DaysRemaining: daysLeft,
		SANs:          sans,
	}
}

func main() {
	rawInput, err := io.ReadAll(os.Stdin)
	if err != nil {
		emit(false, nil, "Failed reading stdin: "+err.Error())
		os.Exit(1)
	}

	var req RequestPayload
	if len(strings.TrimSpace(string(rawInput))) > 0 {
		if err := json.Unmarshal(rawInput, &req); err != nil {
			emit(false, nil, "Invalid JSON payload: "+err.Error())
			os.Exit(1)
		}
	}

	target := sanitizeTarget(req.Target)
	if target == "" || !hostRegex.MatchString(target) {
		emit(false, nil, "Invalid or empty target hostname/IP.")
		return
	}

	ips, err := net.LookupIP(target)
	if err != nil || len(ips) == 0 {
		emit(false, nil, fmt.Sprintf("DNS lookup failed for '%s'", target))
		return
	}

	var validIP net.IP
	for _, ip := range ips {
		if !isPublicIP(ip) {
			emit(false, nil, "Target resolves to a private, loopback, or reserved IP address.")
			return
		}
		if validIP == nil && ip.To4() != nil {
			validIP = ip
		}
	}
	if validIP == nil {
		validIP = ips[0]
	}

	var (
		wg          sync.WaitGroup
		openPorts   []PortFinding
		headerAudit HeaderAudit
		tlsAudit    TlsAudit
	)

	wg.Add(3)
	go func() {
		defer wg.Done()
		openPorts = scanPortsConcurrent(validIP.String())
	}()
	go func() {
		defer wg.Done()
		headerAudit = auditHeaders(target)
	}()
	go func() {
		defer wg.Done()
		tlsAudit = auditTLS(target)
	}()
	wg.Wait()

	emit(true, &ProbeResult{
		Target:      target,
		ResolvedIP:  validIP.String(),
		OpenPorts:   openPorts,
		HeaderAudit: headerAudit,
		TlsAudit:    tlsAudit,
	}, "")
}