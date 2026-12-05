import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export class InspectCommand {
  #bridge;

  constructor(bridge) {
    this.#bridge = bridge;
    this.cooldown = 8;

    this.data = new SlashCommandBuilder()
      .setName('inspect')
      .setDescription('Byte-level static file/hex analyzer (magic bytes, Shannon entropy, strings, SHA-256)')
      .addAttachmentOption((opt) =>
        opt
          .setName('file')
          .setDescription('Upload any file (max 10 MB) for static byte inspection')
      )
      .addStringOption((opt) =>
        opt
          .setName('hex')
          .setDescription('Or paste raw hex bytes directly (e.g. 4d5a9000...)')
          .setMaxLength(1500)
      );
  }

  async execute(interaction) {
    const attachment = interaction.options.getAttachment('file');
    const hexInput = interaction.options.getString('hex');

    if (!attachment && !hexInput) {
      await interaction.reply({
        content: 'Attach a `file` or provide a `hex` byte string to inspect.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (attachment && attachment.size > MAX_ATTACHMENT_BYTES) {
      await interaction.reply({
        content: 'File exceeds the **10 MB** static analysis limit.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    let tempFilePath = null;

    try {
      let payload = {};

      if (attachment) {
        const res = await fetch(attachment.url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) {
          throw new Error(`Failed to download attachment from Discord (HTTP ${res.status})`);
        }
        const arrayBuf = await res.arrayBuffer();
        const tempName = `axo-${crypto.randomBytes(6).toString('hex')}.bin`;
        tempFilePath = path.join(os.tmpdir(), tempName);
        await fs.writeFile(tempFilePath, Buffer.from(arrayBuf));

        payload = {
          file_path: tempFilePath,
          original_name: attachment.name,
        };
      } else {
        payload = {
          hex_data: hexInput,
          original_name: 'raw_hex_input',
        };
      }

      const result = await this.#bridge.runBinary('rust/axo-inspect', payload, { timeoutMs: 10000 });

      if (!result.ok) {
        const errEmbed = new BaseEmbed({
          title: 'Binary Inspection Failed',
          description: `\`\`\`\n${result.error}\n\`\`\``,
          color: 0xff5a3c,
          footer: `AXOLOSINT • Rust Binary Engine (${result.duration_ms}ms)`,
        });
        await interaction.editReply(errEmbed.build());
        return;
      }

      const { data } = result;
      const isAlert = Boolean(data.spoof_warning) || data.entropy >= 7.2 || data.suspicious_strings?.length > 0;

      const embed = new BaseEmbed({
        title: `Static Analysis: ${data.target_name}`,
        color: data.spoof_warning ? 0xff5a3c : isAlert ? 0xffb21f : 0x00e5a0,
        footer: `AXOLOSINT • Rust Binary Engine (${result.duration_ms}ms)`,
      });

      if (data.spoof_warning) {
        embed.addField('Extension Spoofing Alert', `⚠️ **${data.spoof_warning}**`, false);
      }

      embed.addField(
        'File Signature & Digest',
        [
          `**True File Type:** \`${data.detected_type}\``,
          `**Size:** \`${data.size_bytes.toLocaleString()} bytes\``,
          `**SHA-256:** \`${data.sha256}\``,
        ].join('\n'),
        false
      );

      embed.addField(
        'Shannon Entropy (0.0 – 8.0)',
        `**Score:** \`${data.entropy.toFixed(2)} / 8.00\`\n**Assessment:** ${data.entropy_verdict}`,
        false
      );

      const safeCodeBlock = (lines, maxLen = 1000) => {
        const sanitized = lines.map((l) => String(l).replace(/```/g, '`\u200b``'));
        let body = sanitized.join('\n');
        if (body.length > maxLen) {
          body = `${body.slice(0, maxLen - 4)}\n...`;
        }
        return `\`\`\`\n${body}\n\`\`\``;
      };

      if (data.suspicious_strings?.length) {
        embed.addField(
          `Flagged Strings (${data.suspicious_strings.length})`,
          safeCodeBlock(data.suspicious_strings),
          false
        );
      }

      if (data.strings_sample?.length) {
        embed.addField(
          `Extracted Printable Strings (${data.strings_total} total)`,
          safeCodeBlock(data.strings_sample),
          false
        );
      } else {
        embed.addField('Extracted Printable Strings', '*No printable ASCII sequences (>= 5 chars) found.*', false);
      }

      await interaction.editReply(embed.build());
    } finally {
      if (tempFilePath) {
        await fs.unlink(tempFilePath).catch(() => {});
      }
    }
  }
}