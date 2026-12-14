import os from 'node:os';
import { SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';

function formatUptime(seconds) {
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return [d ? `${d}d` : null, h ? `${h}h` : null, m ? `${m}m` : null, `${rem}s`]
    .filter(Boolean)
    .join(' ');
}

export class BotHealthCommand {
  constructor() {
    this.cooldown = 5;
    this.data = new SlashCommandBuilder()
      .setName('bothealth')
      .setDescription('Check AXO’s vitals and axolotl health diagnosis');
  }

  async execute(interaction) {
    const ping = Math.max(0, Math.round(interaction.client.ws.ping));
    const mem = process.memoryUsage();
    const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
    const heapUsedMb = (mem.heapUsed / 1024 / 1024).toFixed(1);
    const heapTotalMb = (mem.heapTotal / 1024 / 1024).toFixed(1);
    const heapPct = Math.min(100, Math.round((mem.heapUsed / Math.max(1, mem.heapTotal)) * 100));
    const o2Sat = Math.max(70, 100 - Math.round(heapPct * 0.15));

    const cpu = process.cpuUsage();
    const totalCpuSec = ((cpu.user + cpu.system) / 1_000_000).toFixed(1);
    const uptimeSec = process.uptime();
    const cpuPct = Math.min(
      100,
      ((cpu.user + cpu.system) / 1_000_000 / Math.max(1, uptimeSec * os.cpus().length)) * 100
    ).toFixed(1);

    const totalMemGb = (os.totalmem() / 1024 / 1024 / 1024).toFixed(1);
    const freeMemGb = (os.freemem() / 1024 / 1024 / 1024).toFixed(1);
    const usedMemGb = ((os.totalmem() - os.freemem()) / 1024 / 1024 / 1024).toFixed(1);
    const extMb = (mem.external / 1024 / 1024).toFixed(1);
    const cpuModel = os.cpus()[0]?.model?.trim() || 'Unknown CPU';
    const cpuCores = os.cpus().length;
    const load1m = os.loadavg()[0]?.toFixed(2) || '0.00';

    const heartStatus =
      ping < 100 ? 'Steady Gill Flutter 💚' : ping < 250 ? 'Mildly Excited 💛' : 'Gill Tachycardia ❤️';
    const overallColor = ping < 250 && heapPct < 85 ? 0x00e5a0 : 0xffb21f;
    const diagnosis =
      ping < 250 && heapPct < 85
        ? '🫧 **Healthy & Vibing** — Gills are pink, water is crisp, all systems nominal.'
        : '⚠️ **Needs Fresh Tank Water** — Elevated latency or metabolic load detected.';

    const embed = new BaseEmbed({
      title: '🩺 AXO • Axolotl Medical Diagnosis',
      description: diagnosis,
      color: overallColor,
      footer: `AXOLOSINT • Node ${process.version} • ${os.platform()} ${os.arch()}`,
    })
      .addField('💓 Heartbeat (WS Latency)', `\`${ping} ms\`\n*${heartStatus}*`, true)
      .addField('🫧 O2 Saturation (Heap)', `\`${o2Sat}% O2\`\n\`${heapUsedMb} / ${heapTotalMb} MB\` (${rssMb} MB RSS • ${extMb} MB Ext)`, true)
      .addField('⚡ Metabolic Load (CPU)', `\`${cpuPct}%\` avg (\`${cpuCores} cores\`)\n\`${totalCpuSec}s\` CPU time • Load \`${load1m}\``, true)
      .addField('🧠 Tank Capacity (System RAM)', `\`${usedMemGb} / ${totalMemGb} GB\`\n\`${freeMemGb} GB\` free`, true)
      .addField('🕰️ Tank Uptime', `\`${formatUptime(uptimeSec)}\`\nPID \`${process.pid}\``, true)
      .addField('🌊 Habitat', `\`${interaction.client.guilds.cache.size}\` server(s) • \`${interaction.client.channels.cache.size}\` ch\n\`${interaction.client.users.cache.size}\` cached user(s)`, true)
      .addField('🧬 Tank Hardware', `\`${cpuModel}\``, false)
      .build();

    await interaction.reply(embed);
  }
}
