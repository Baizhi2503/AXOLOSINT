import { SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';

export class ProbeCommand {
  #bridge;

  constructor(bridge) {
    this.#bridge = bridge;
    this.cooldown = 10;

    this.data = new SlashCommandBuilder()
      .setName('probe')
      .setDescription('Concurrent TCP port scan, HTTP security header audit, and TLS cert inspection')
      .addStringOption((opt) =>
        opt
          .setName('target')
          .setDescription('Public domain or IPv4 address (e.g. tryhackme.com)')
          .setRequired(true)
          .setMaxLength(253)
      );
  }

  async execute(interaction) {
    await interaction.deferReply();

    const target = interaction.options.getString('target', true);
    const result = await this.#bridge.runBinary('go/axo-probe', { target }, { timeoutMs: 12000 });

    if (!result.ok) {
      const errEmbed = new BaseEmbed({
        title: 'Network Probe Failed',
        description: `\`\`\`\n${result.error}\n\`\`\``,
        color: 0xff5a3c,
        footer: `AXOLOSINT • Go Concurrency Engine (${result.duration_ms}ms)`,
      });

      await interaction.editReply(errEmbed.build());
      return;
    }

    const { data } = result;
    const gradeColors = {
      A: 0x00e5a0,
      B: 0x4fdc7b,
      C: 0xffb21f,
      D: 0xff9f1c,
      F: 0xff5a3c,
    };

    const embed = new BaseEmbed({
      title: `Active Probe: ${data.target} (${data.resolved_ip})`,
      color: gradeColors[data.header_audit?.grade] || 0x33c6ff,
      footer: `AXOLOSINT • Go Concurrency Engine (${result.duration_ms}ms)`,
    });

    // 1. Open Ports & Banners
    if (data.open_ports?.length) {
      const portLines = data.open_ports.map((p) =>
        p.banner
          ? `• **${p.port}/${p.service}** — \`${p.banner}\``
          : `• **${p.port}/${p.service}** — Open`
      );
      embed.addField(`Open TCP Ports (${data.open_ports.length} found)`, portLines.join('\n'), false);
    } else {
      embed.addField('Open TCP Ports', '*No common ports responded within timeout.*', false);
    }

    // 2. HTTP Security Headers
    const hdr = data.header_audit;
    if (hdr && !hdr.error) {
      const missingText = hdr.missing?.length
        ? hdr.missing.map((h) => `\`${h}\``).join(', ')
        : 'None — all audited headers present!';

      embed.addField(
        `HTTP Security Headers • Grade ${hdr.grade} (${hdr.score}/${hdr.max_score})`,
        [
          `**Endpoint:** \`${hdr.url}\` (HTTP ${hdr.status_code})`,
          `**Server Banner:** \`${hdr.server}\``,
          `**Missing Headers:** ${missingText}`,
        ].join('\n'),
        false
      );
    } else if (hdr?.error) {
      embed.addField('HTTP Security Headers', `*${hdr.error}*`, false);
    }

    // 3. TLS Certificate Inspection
    const tls = data.tls_audit;
    if (tls && tls.valid) {
      embed.addField(
        'SSL / TLS Certificate',
        [
          `**Protocol:** \`${tls.version}\` • **Cipher:** \`${tls.cipher_suite}\``,
          `**Issuer:** ${tls.issuer}`,
          `**Expires:** \`${tls.expires_at}\` (**${tls.days_remaining}** days left)`,
          tls.sans?.length ? `**SANs:** \`${tls.sans.join(', ')}\`` : null,
        ]
          .filter(Boolean)
          .join('\n'),
        false
      );
    } else if (tls?.error) {
      embed.addField('SSL / TLS Certificate', `*No TLS handshake on 443 (${tls.error})*`, false);
    }

    await interaction.editReply(embed.build());
  }
}