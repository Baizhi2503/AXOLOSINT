import fs from 'fs';
import path from 'path';
import { EmbedBuilder, AttachmentBuilder } from 'discord.js';

export class BaseEmbed {
  static DEFAULT_COLOR = 0xff4f9e;
  #embed;
  #files = [];

  constructor({ title, description = null, color = BaseEmbed.DEFAULT_COLOR, footer = 'AXOLOSINT • Resource & Utility Bot' } = {}) {
    this.#embed = new EmbedBuilder().setColor(color).setTimestamp();

    if (title) this.#embed.setTitle(title);
    if (description) this.#embed.setDescription(description);
    if (footer) this.#embed.setFooter({ text: footer });
  }

  addField(name, value, inline = false) {
    this.#embed.addFields({ name, value, inline });
    return this;
  }

  addFields(fieldsArray) {
    this.#embed.addFields(fieldsArray);
    return this;
  }

  attachLocalImage(filename, imgDir = path.join(process.cwd(), 'img')) {
    if (!filename) return this;

    const fullPath = path.join(imgDir, filename);
    if (fs.existsSync(fullPath)) {
      const attachment = new AttachmentBuilder(fullPath, { name: filename });
      this.#files.push(attachment);
      this.#embed.setImage(`attachment://${filename}`);
    } else {
      console.warn(`[BaseEmbed] Image not found in /img: ${filename}`);
    }

    return this;
  }

  build() {
    return {
      embeds: [this.#embed],
      files: this.#files,
    };
  }
}