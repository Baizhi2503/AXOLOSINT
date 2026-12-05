import { SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';

export class ReconCommand {
  #bridge;

  constructor(bridge) {
    this.#bridge = bridge;
    this.cooldown = 8;

    this.data = new SlashCommandBuilder()
      .setName('recon')
      .setDescription('Run passive OSINT reconnaissance (DNS, WHOIS, IP/ASN) on a domain or IP')
      .addStringOption((opt) =>
        opt
          .setName('target')
          .setDescription('Public domain or IPv4/IPv6 address (e.g. tryhackme.com)')
          .setRequired(true)
          .setMaxLength(253)
      );
  }

  async execute(interaction) {
    await interaction.deferReply();

    const target = interaction.options.getString('target', true);
    const result = await this.#bridge.runPython('recon.py', { target }, { timeoutMs: 12000 });

    if (!result.ok) {
      const errEmbed = new BaseEmbed({
        title: 'Reconnaissance Failed',
        description: `\`\`\`\n${result.error}\n\`\`\``,
        color: 0xff5a3c,
        footer: `AXOLOSINT • Python Recon Engine (${result.duration_ms}ms)`,
      });

      await interaction.editReply(errEmbed.build());
      return;
    }

    const { data } = result;
    const embed = new BaseEmbed({
      title: `OSINT Recon: ${data.target}`,
      color: 0x33c6ff,
      footer: `AXOLOSINT • Python Recon Engine (${result.duration_ms}ms)`,
    });

    if (data.ip_intel && !data.ip_intel.error) {
      const ip = data.ip_intel;
      embed.addField(
        'Host & Network Intel',
        [
          `**Resolved IP:** \`${ip.ip}\``,
          `**ASN:** \`${ip.asn || 'N/A'}\``,
          `**ISP / Org:** ${ip.isp || 'N/A'} (${ip.org || 'N/A'})`,
          `**Location:** ${ip.location || 'Unknown'}`,
        ].join('\n'),
        false
      );
    } else if (data.ip_intel?.error) {
      embed.addField('Host & Network Intel', `*${data.ip_intel.error}*`, false);
    }

    if (data.whois && !data.whois.error) {
      const w = data.whois;
      embed.addField(
        'WHOIS Registration',
        [
          `**Registrar:** ${w.registrar}`,
          `**Organization:** ${w.org} (${w.country})`,
          `**Created:** \`${w.creation_date || 'N/A'}\` • **Expires:** \`${w.expiration_date || 'N/A'}\``,
          w.name_servers?.length ? `**Name Servers:** \`${w.name_servers.join(', ')}\`` : null,
        ]
          .filter(Boolean)
          .join('\n'),
        false
      );
    }

    if (data.dns) {
      const dnsLines = [];
      if (data.dns.A?.length) dnsLines.push(`**A:** \`${data.dns.A.join(', ')}\``);
      if (data.dns.AAAA?.length) dnsLines.push(`**AAAA:** \`${data.dns.AAAA.join(', ')}\``);
      if (data.dns.MX?.length) dnsLines.push(`**MX:** \`${data.dns.MX.slice(0, 3).join(', ')}\``);
      if (data.dns.NS?.length) dnsLines.push(`**NS:** \`${data.dns.NS.slice(0, 4).join(', ')}\``);
      if (data.dns.TXT?.length) {
        const txtSample = data.dns.TXT.slice(0, 2)
          .map((t) => (t.length > 80 ? `${t.slice(0, 77)}...` : t))
          .join(' | ');
        dnsLines.push(`**TXT:** \`${txtSample}\``);
      }

      embed.addField(
        'DNS Records',
        dnsLines.length ? dnsLines.join('\n') : '*No public DNS records returned.*',
        false
      );
    }

    await interaction.editReply(embed.build());
  }
}
