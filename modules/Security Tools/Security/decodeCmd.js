import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
const SESSION_TTL_MS = 15 * 60 * 1000;

const CHEF_MODES = {
  data_format: {
    label: 'Data Format (Base64 / Hex / Bin / URL)',
    emoji: '🔢',
    ops: [
      { id: 'from_base64', label: 'From Base64', style: ButtonStyle.Primary },
      { id: 'to_base64', label: 'To Base64', style: ButtonStyle.Secondary },
      { id: 'from_hex', label: 'From Hex', style: ButtonStyle.Primary },
      { id: 'to_hex', label: 'To Hex', style: ButtonStyle.Secondary },
      { id: 'url_decode', label: 'URL Decode', style: ButtonStyle.Primary },
      { id: 'url_encode', label: 'URL Encode', style: ButtonStyle.Secondary },
      { id: 'from_binary', label: 'From Binary', style: ButtonStyle.Primary },
      { id: 'to_binary', label: 'To Binary', style: ButtonStyle.Secondary },
      { id: 'from_base32', label: 'From Base32', style: ButtonStyle.Primary },
      { id: 'to_base32', label: 'To Base32', style: ButtonStyle.Secondary },
    ],
  },
  crypto: {
    label: 'Encryption / Classical Ciphers',
    emoji: '🔐',
    ops: [
      { id: 'rot13', label: 'ROT13', style: ButtonStyle.Primary },
      { id: 'atbash', label: 'Atbash', style: ButtonStyle.Primary },
      { id: 'xor_brute', label: 'XOR Brute (1-Byte)', style: ButtonStyle.Success },
      { id: 'modal:xor', label: 'XOR Key...', style: ButtonStyle.Primary },
      { id: 'modal:caesar', label: 'Caesar (+N)...', style: ButtonStyle.Primary },
      { id: 'modal:vigenere_dec', label: 'Vigenere Decrypt...', style: ButtonStyle.Primary },
      { id: 'modal:vigenere_enc', label: 'Vigenere Encrypt...', style: ButtonStyle.Secondary },
    ],
  },
  public_key: {
    label: 'Public Key / Tokens (JWT / PEM)',
    emoji: '🪪',
    ops: [
      { id: 'jwt_decode', label: 'JWT Inspect', style: ButtonStyle.Primary },
      { id: 'pem_inspect', label: 'PEM Cert/Key Info', style: ButtonStyle.Primary },
      { id: 'b64url_decode', label: 'From Base64URL', style: ButtonStyle.Primary },
      { id: 'b64url_encode', label: 'To Base64URL', style: ButtonStyle.Secondary },
      { id: 'hex_dump', label: 'DER / Hex Dump', style: ButtonStyle.Secondary },
    ],
  },
  arithmetic: {
    label: 'Arithmetic / Bitwise Logic',
    emoji: '🧮',
    ops: [
      { id: 'modal:xor', label: 'XOR Key...', style: ButtonStyle.Primary },
      { id: 'modal:add_bytes', label: 'ADD Bytes (+N)...', style: ButtonStyle.Primary },
      { id: 'modal:sub_bytes', label: 'SUB Bytes (-N)...', style: ButtonStyle.Primary },
      { id: 'bitwise_not', label: 'Bitwise NOT', style: ButtonStyle.Primary },
      { id: 'reverse', label: 'Reverse Bytes', style: ButtonStyle.Secondary },
      { id: 'byte_freq', label: 'Byte Frequency', style: ButtonStyle.Secondary },
    ],
  },
  networking: {
    label: 'Networking & Defang',
    emoji: '🌐',
    ops: [
      { id: 'defang', label: 'Defang URL/IP', style: ButtonStyle.Primary },
      { id: 'fang', label: 'Fang URL/IP', style: ButtonStyle.Primary },
      { id: 'ip_convert', label: 'IPv4/IPv6 <-> Int/Hex', style: ButtonStyle.Primary },
      { id: 'parse_uri', label: 'Parse URI & Params', style: ButtonStyle.Primary },
      { id: 'extract_ips', label: 'Extract IPs & Domains', style: ButtonStyle.Success },
    ],
  },
  datetime: {
    label: 'Date / Time & Forensics Epochs',
    emoji: '⏱️',
    ops: [
      { id: 'unix_convert', label: 'Unix <-> UTC/ISO', style: ButtonStyle.Primary },
      { id: 'win_filetime', label: 'Windows FILETIME', style: ButtonStyle.Primary },
      { id: 'webkit_time', label: 'Chrome/WebKit Time', style: ButtonStyle.Primary },
      { id: 'now_epoch', label: 'Current Epoch', style: ButtonStyle.Secondary },
    ],
  },
  extractors: {
    label: 'IOC & Artifact Extractors',
    emoji: '🧲',
    ops: [
      { id: 'extract_iocs', label: 'Extract All IOCs', style: ButtonStyle.Success },
      { id: 'extract_urls', label: 'Extract URLs', style: ButtonStyle.Primary },
      { id: 'extract_ips', label: 'Extract IPs/Domains', style: ButtonStyle.Primary },
      { id: 'extract_hashes', label: 'Extract MD5/SHA256', style: ButtonStyle.Primary },
      { id: 'extract_emails', label: 'Extract Emails', style: ButtonStyle.Primary },
      { id: 'strings', label: 'Extract Strings', style: ButtonStyle.Secondary },
    ],
  },
  compression: {
    label: 'Compression (Gzip / Zlib / Deflate)',
    emoji: '🗜️',
    ops: [
      { id: 'gunzip', label: 'Gunzip (Decompress)', style: ButtonStyle.Primary },
      { id: 'gzip', label: 'Gzip (Compress)', style: ButtonStyle.Secondary },
      { id: 'zlib_inflate', label: 'Zlib Inflate', style: ButtonStyle.Primary },
      { id: 'zlib_deflate', label: 'Zlib Deflate', style: ButtonStyle.Secondary },
      { id: 'raw_inflate', label: 'Raw Deflate Inflate', style: ButtonStyle.Primary },
    ],
  },
  hashing: {
    label: 'Hashing & Checksums',
    emoji: '#️⃣',
    ops: [
      { id: 'md5', label: 'MD5', style: ButtonStyle.Primary },
      { id: 'sha1', label: 'SHA-1', style: ButtonStyle.Primary },
      { id: 'sha256', label: 'SHA-256', style: ButtonStyle.Primary },
      { id: 'sha512', label: 'SHA-512', style: ButtonStyle.Primary },
      { id: 'crc32', label: 'CRC32', style: ButtonStyle.Secondary },
      { id: 'modal:hmac_sha256', label: 'HMAC-SHA256...', style: ButtonStyle.Success },
    ],
  },
  code_tidy: {
    label: 'Code Tidy & Escaping',
    emoji: '🧹',
    ops: [
      { id: 'json_beautify', label: 'JSON Beautify', style: ButtonStyle.Primary },
      { id: 'json_minify', label: 'JSON Minify', style: ButtonStyle.Secondary },
      { id: 'escape_str', label: 'Escape String', style: ButtonStyle.Primary },
      { id: 'unescape_str', label: 'Unescape String', style: ButtonStyle.Primary },
      { id: 'strip_tags', label: 'Strip HTML / ANSI', style: ButtonStyle.Primary },
    ],
  },
  forensics: {
    label: 'Binary Forensics & Entropy',
    emoji: '🔬',
    ops: [
      { id: 'magic_check', label: 'Magic & Entropy', style: ButtonStyle.Primary },
      { id: 'hex_dump', label: 'Hex Dump (xxd)', style: ButtonStyle.Primary },
      { id: 'strings', label: 'Strings (>= 6)', style: ButtonStyle.Primary },
      { id: 'byte_freq', label: 'Byte Frequency', style: ButtonStyle.Secondary },
      { id: 'strip_nulls', label: 'Strip Null Bytes', style: ButtonStyle.Secondary },
    ],
  },
  utils: {
    label: 'Text & Encoding Utils',
    emoji: '🧰',
    ops: [
      { id: 'utf16le_to_utf8', label: 'UTF-16LE -> UTF-8', style: ButtonStyle.Primary },
      { id: 'to_upper', label: 'Uppercase', style: ButtonStyle.Secondary },
      { id: 'to_lower', label: 'Lowercase', style: ButtonStyle.Secondary },
      { id: 'text_stats', label: 'Line/Word/Byte Count', style: ButtonStyle.Primary },
      { id: 'sort_lines', label: 'Sort Lines', style: ButtonStyle.Secondary },
      { id: 'unique_lines', label: 'Unique Lines', style: ButtonStyle.Secondary },
    ],
  },
};

const PARAM_MODAL_META = {
  xor: {
    title: 'XOR Key Transform',
    label: 'XOR Key (plain text or 0xHEX like 0x41)',
    placeholder: 'e.g. 0x55 or cyberchef',
  },
  caesar: {
    title: 'Caesar Cipher Shift',
    label: 'Shift Amount (-25 to 25)',
    placeholder: 'e.g. 13 or -3',
  },
  vigenere_dec: {
    title: 'Vigenere Decrypt',
    label: 'Alphabetic Key (A-Z)',
    placeholder: 'e.g. AXOLOSINT',
  },
  vigenere_enc: {
    title: 'Vigenere Encrypt',
    label: 'Alphabetic Key (A-Z)',
    placeholder: 'e.g. AXOLOSINT',
  },
  add_bytes: {
    title: 'ADD Byte Offset',
    label: 'Integer Offset (-255 to 255)',
    placeholder: 'e.g. 5 or -12',
  },
  sub_bytes: {
    title: 'SUB Byte Offset',
    label: 'Integer Offset to Subtract',
    placeholder: 'e.g. 5',
  },
  hmac_sha256: {
    title: 'HMAC-SHA256 Signature',
    label: 'Secret Key',
    placeholder: 'Enter HMAC secret key...',
  },
};

export class DecodeCommand {
  #bridge;
  #sessions = new Map();

  constructor(bridge) {
    this.#bridge = bridge;
    this.cooldown = 5;

    const modeChoices = Object.entries(CHEF_MODES).map(([value, cfg]) => ({
      name: `${cfg.emoji} ${cfg.label}`,
      value,
    }));

    this.data = new SlashCommandBuilder()
      .setName('decode')
      .setDescription('Open AXO Decoder/Analyser — multi-mode encoder, decoder, crypto & forensics workbench')
      .addStringOption((opt) =>
        opt
          .setName('operation_mode')
          .setDescription('Decoder/Analyser tool category to open first (switchable live inside the dashboard)')
          .addChoices(...modeChoices)
      )
      .addStringOption((opt) =>
        opt
          .setName('query')
          .setDescription('Text, Base64, Hex, URL, JWT, or timestamp to load')
          .setMaxLength(1800)
      )
      .addAttachmentOption((opt) =>
        opt
          .setName('file')
          .setDescription('File (max 2 MB) to load into the Decoder/Analyser buffer')
      );
  }

  #sanitizeCodeBlock(text, maxLen = 1350) {
    const clean = String(text || '')
      .replace(/```/g, '`\u200b``')
      .replace(/@(everyone|here)/gi, '@\u200b$1');
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 4)}\n...` : clean;
  }

  #refreshSession(session) {
    if (session.timer) clearTimeout(session.timer);
    session.timer = setTimeout(() => {
      this.#sessions.delete(session.id);
    }, SESSION_TTL_MS);
  }

  #buildComponents(session) {
    const modeCfg = CHEF_MODES[session.mode] || CHEF_MODES.data_format;

    // Row 1: Mode switcher dropdown
    const modeMenu = new StringSelectMenuBuilder()
      .setCustomId(`decode:${session.id}:mode`)
      .setPlaceholder('Switch Decoder/Analyser Operation Mode...')
      .addOptions(
        Object.entries(CHEF_MODES).map(([key, cfg]) => ({
          label: cfg.label,
          value: key,
          emoji: cfg.emoji,
          default: key === session.mode,
        }))
      );

    const rows = [new ActionRowBuilder().addComponents(modeMenu)];

    // Rows 2 & 3: Mode-specific operation buttons (up to 5 per row)
    for (let i = 0; i < modeCfg.ops.length; i += 5) {
      const slice = modeCfg.ops.slice(i, i + 5);
      const opRow = new ActionRowBuilder().addComponents(
        slice.map((op) =>
          new ButtonBuilder()
            .setCustomId(`decode:${session.id}:op:${op.id}`)
            .setLabel(op.label)
            .setStyle(op.style)
        )
      );
      rows.push(opRow);
    }

    // Final Row: Recipe & Buffer controls
    const controlRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`decode:${session.id}:ctrl:undo`)
        .setLabel('Undo Step')
        .setEmoji('⏪')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(session.history.length === 0),
      new ButtonBuilder()
        .setCustomId(`decode:${session.id}:ctrl:export`)
        .setLabel('Export File')
        .setEmoji('💾')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`decode:${session.id}:ctrl:reset`)
        .setLabel('Reset Input')
        .setEmoji('↩️')
        .setStyle(ButtonStyle.Danger)
    );
    rows.push(controlRow);

    return rows;
  }

  #renderDashboard(session, lastDurationMs = 0, errorBanner = null) {
    const modeCfg = CHEF_MODES[session.mode] || CHEF_MODES.data_format;
    const recipeText = session.history.length
      ? session.history.map((h, i) => `\`${i + 1}.\` ${h.label}`).join(' → ')
      : '*Raw Input (No operations baked yet)*';

    const preview = this.#sanitizeCodeBlock(session.previewText, 1300);
    const metaLine = [
      `**Mode:** ${modeCfg.emoji} \`${modeCfg.label}\``,
      `**Size:** \`${session.byteLen.toLocaleString()} B\``,
      `**Type:** \`${session.isBinary ? 'Binary' : 'UTF-8'}\``,
    ].join('  •  ');

    const descParts = [
      `**Source:** \`${session.sourceName}\`  •  **SHA-256:** \`${session.sha256.slice(0, 16)}...\``,
      metaLine,
      `**Recipe:** ${recipeText}`,
    ];

    if (session.notes) {
      descParts.push(`**Engine Note:** \`${this.#sanitizeCodeBlock(session.notes, 220)}\``);
    }
    if (errorBanner) {
      descParts.push(`⚠️ **Operation Failed:** \`${this.#sanitizeCodeBlock(errorBanner, 220)}\``);
    }

    const safePreview = (preview || '(empty)').replace(/```/g, '`\u200b``');
    descParts.push(`**Output Buffer:**\n\`\`\`\n${safePreview}\n\`\`\``);

    let fullDesc = descParts.join('\n');
    if (fullDesc.length > 4000) {
      fullDesc = `${fullDesc.slice(0, 3990)}\n...\n\`\`\``;
    }

    const embedBuilt = new BaseEmbed({
      title: '🧪 AXO Decoder/Analyser • Polyglot Transform Workbench',
      description: fullDesc,
      color: errorBanner ? 0xff5a3c : 0x33c6ff,
      footer: `AXOLOSINT • Rust Decoder/Analyser Engine (${lastDurationMs}ms) • Session expires in 15m`,
    }).build();

    const files = [];
    if (session.byteLen > 1300 || session.isBinary) {
      const buf = Buffer.from(session.currentB64, 'base64');
      const ext = session.isBinary ? 'bin' : 'txt';
      files.push(new AttachmentBuilder(buf, { name: `axo-chef-output.${ext}` }));
    }

    return {
      ...embedBuilt,
      files,
      attachments: [],
      components: this.#buildComponents(session),
      allowedMentions: { parse: [] },
    };
  }

  async execute(interaction) {
    let activeCount = 0;
    for (const s of this.#sessions.values()) {
      if (s.ownerId === interaction.user.id) activeCount++;
    }
    if (activeCount >= 3) {
      return interaction.reply({
        content: '⚠️ You already have **3** active `/decode` sessions open. Wait for one to expire before opening another.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const mode = interaction.options.getString('operation_mode') || 'data_format';
    const attachment = interaction.options.getAttachment('file');
    const query = interaction.options.getString('query');

    if (!attachment && (!query || !query.trim())) {
      return interaction.reply({
        content: '❌ Provide at least one input: enter a `query` string or attach a `file`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (attachment && attachment.size > MAX_FILE_BYTES) {
      return interaction.reply({
        content: '❌ File exceeds the **2 MB** Decoder/Analyser buffer limit.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();

    let tempPath = null;
    try {
      let payload;
      let sourceName;

      if (attachment) {
        const res = await fetch(attachment.url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) {
          throw new Error(`Failed to download attachment (HTTP ${res.status})`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        tempPath = path.join(os.tmpdir(), `axo-chef-${crypto.randomBytes(8).toString('hex')}.bin`);
        await fs.writeFile(tempPath, buf);

        payload = { op: 'load', file_path: tempPath };
        sourceName = attachment.name.replace(/[`\r\n]/g, '').slice(0, 64) || 'uploaded_file';
      } else {
        payload = {
          op: 'load',
          input_b64: Buffer.from(query, 'utf-8').toString('base64'),
        };
        sourceName = 'Inline Query';
      }

      const initRes = await this.#bridge.runBinary('rust/axo-chef', payload, { timeoutMs: 8000 });
      if (!initRes.ok) {
        return interaction.editReply({
          content: `❌ Failed initializing Decoder/Analyser buffer: \`${initRes.error}\``,
        });
      }

      const initialSnapshot = {
        b64: initRes.data.output_b64,
        previewText: initRes.data.preview_text,
        isBinary: initRes.data.is_binary,
        byteLen: initRes.data.byte_len,
        sha256: initRes.data.sha256,
        notes: null,
      };

      const sessionId = crypto.randomBytes(6).toString('hex');
      const session = {
        id: sessionId,
        ownerId: interaction.user.id,
        mode,
        sourceName,
        initial: initialSnapshot,
        currentB64: initialSnapshot.b64,
        previewText: initialSnapshot.previewText,
        isBinary: initialSnapshot.isBinary,
        byteLen: initialSnapshot.byteLen,
        sha256: initialSnapshot.sha256,
        notes: null,
        history: [], // [{ label, snapshot }]
        timer: null,
      };

      this.#sessions.set(sessionId, session);
      this.#refreshSession(session);

      await interaction.editReply(this.#renderDashboard(session, initRes.duration_ms));
    } finally {
      if (tempPath) {
        await fs.unlink(tempPath).catch(() => {});
      }
    }
  }

  async #applyTransform(session, op, param = null) {
    const res = await this.#bridge.runBinary(
      'rust/axo-chef',
      {
        op,
        input_b64: session.currentB64,
        param,
      },
      { timeoutMs: 8000 }
    );

    if (!res.ok) {
      return { ok: false, error: res.error, durationMs: res.duration_ms };
    }

    const prevSnapshot = {
      b64: session.currentB64,
      previewText: session.previewText,
      isBinary: session.isBinary,
      byteLen: session.byteLen,
      sha256: session.sha256,
      notes: session.notes,
    };

    if (session.history.length >= 15) {
      session.history.shift();
    }
    session.history.push({ label: res.data.op_label, snapshot: prevSnapshot });
    session.currentB64 = res.data.output_b64;
    session.previewText = res.data.preview_text;
    session.isBinary = res.data.is_binary;
    session.byteLen = res.data.byte_len;
    session.sha256 = res.data.sha256;
    session.notes = res.data.notes || null;

    return { ok: true, durationMs: res.duration_ms };
  }

  #restoreSnapshot(session, snap) {
    session.currentB64 = snap.b64;
    session.previewText = snap.previewText;
    session.isBinary = snap.isBinary;
    session.byteLen = snap.byteLen;
    session.sha256 = snap.sha256;
    session.notes = snap.notes;
  }

  async handleSelectMenu(interaction) {
    const [, sessionId, action] = interaction.customId.split(':');
    if (action !== 'mode') return;

    const session = this.#sessions.get(sessionId);
    if (!session) {
      return interaction.reply({
        content: '⏳ This Decoder/Analyser session expired. Run `/decode` again.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.user.id !== session.ownerId) {
      return interaction.reply({
        content: '❌ Only the operator who opened this workbench can switch modes.',
        flags: MessageFlags.Ephemeral,
      });
    }

    this.#refreshSession(session);
    const chosenMode = interaction.values[0];
    if (CHEF_MODES[chosenMode]) {
      session.mode = chosenMode;
    }

    await interaction.update(this.#renderDashboard(session, 0));
  }

  async handleButton(interaction) {
    const [, sessionId, group, opOrModal, modalOp] = interaction.customId.split(':');
    const session = this.#sessions.get(sessionId);

    if (!session) {
      return interaction.reply({
        content: '⏳ This Decoder/Analyser session expired. Run `/decode` again.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.user.id !== session.ownerId) {
      return interaction.reply({
        content: '❌ Only the operator who opened this `/decode` workbench can control it.',
        flags: MessageFlags.Ephemeral,
      });
    }

    this.#refreshSession(session);

    // Parameterized operations open a targeted modal
    if (group === 'op' && opOrModal === 'modal' && modalOp) {
      const meta = PARAM_MODAL_META[modalOp];
      if (!meta) return;

      const modal = new ModalBuilder()
        .setCustomId(`decode:${sessionId}:param:${modalOp}`)
        .setTitle(meta.title);

      const paramInput = new TextInputBuilder()
        .setCustomId('op_param')
        .setLabel(meta.label)
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(meta.placeholder)
        .setMaxLength(80)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(paramInput));
      return interaction.showModal(modal);
    }

    if (group === 'ctrl' && opOrModal === 'export') {
      const buf = Buffer.from(session.currentB64, 'base64');
      const ext = session.isBinary ? 'bin' : 'txt';
      const file = new AttachmentBuilder(buf, { name: `axolosint-decoded.${ext}` });
      return interaction.reply({
        content: `💾 Exported **${session.byteLen.toLocaleString()} bytes** (SHA-256: \`${session.sha256}\`):`,
        files: [file],
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferUpdate();

    if (group === 'ctrl' && opOrModal === 'undo') {
      const last = session.history.pop();
      if (last) {
        this.#restoreSnapshot(session, last.snapshot);
      }
      return interaction.editReply(this.#renderDashboard(session, 0));
    }

    if (group === 'ctrl' && opOrModal === 'reset') {
      session.history = [];
      this.#restoreSnapshot(session, session.initial);
      return interaction.editReply(this.#renderDashboard(session, 0));
    }

    if (group === 'op') {
      const opRes = await this.#applyTransform(session, opOrModal);
      await interaction.editReply(
        this.#renderDashboard(session, opRes.durationMs, opRes.ok ? null : opRes.error)
      );
    }
  }

  async handleModal(interaction) {
    const [, sessionId, , opName] = interaction.customId.split(':');
    const session = this.#sessions.get(sessionId);

    if (!session || interaction.user.id !== session.ownerId) {
      return interaction.reply({
        content: '❌ Invalid or expired Decoder/Analyser session.',
        flags: MessageFlags.Ephemeral,
      });
    }

    this.#refreshSession(session);
    const paramVal = interaction.fields.getTextInputValue('op_param').trim();

    await interaction.deferUpdate();
    const opRes = await this.#applyTransform(session, opName, paramVal);
    await interaction.editReply(
      this.#renderDashboard(session, opRes.durationMs, opRes.ok ? null : opRes.error)
    );
  }
}