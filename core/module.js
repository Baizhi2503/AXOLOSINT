import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

export class BaseModule {
  constructor(name) {
    if (new.target === BaseModule) {
      throw new Error('BaseModule is abstract and cannot be instantiated directly.');
    }
    this.name = name;
    this.commands = [];
  }

  async init() {
  }

  registerEvents(client) {
  }

  async shutdown() {
  }

  getCommands() {
    return this.commands;
  }
}

export class ModuleManager {
  #modules = new Map();
  #modulesDir;

  constructor(modulesDir = path.join(process.cwd(), 'modules')) {
    this.#modulesDir = modulesDir;
  }

  async #loadFolder(folderPath) {
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    const jsFiles = entries.filter((e) => e.isFile() && e.name.endsWith('.js'));

    for (const file of jsFiles) {
      const fileUrl = pathToFileURL(path.join(folderPath, file.name)).href;
      const imported = await import(fileUrl);

      if (imported.default && imported.default.prototype instanceof BaseModule) {
        const instance = new imported.default(this.#dbs, this.#bridge);
        await instance.init();
        this.#modules.set(instance.name, instance);
        console.log(`[ModuleManager] Loaded module: ${instance.name}`);
      }
    }

    for (const sub of entries.filter((e) => e.isDirectory())) {
      await this.#loadFolder(path.join(folderPath, sub.name));
    }
  }

  #dbs;
  #bridge;

  async loadAll(dbs = {}, bridge = null) {
    if (!fs.existsSync(this.#modulesDir)) return [];
    this.#dbs = dbs;
    this.#bridge = bridge;

    const folders = fs.readdirSync(this.#modulesDir, { withFileTypes: true })
      .filter((dirent) => dirent.isDirectory());

    for (const folder of folders) {
      await this.#loadFolder(path.join(this.#modulesDir, folder.name));
    }

    return Array.from(this.#modules.values());
  }

  registerAllEvents(client) {
    for (const mod of this.#modules.values()) {
      mod.registerEvents(client);
    }
  }

  async shutdownAll() {
    for (const mod of Array.from(this.#modules.values()).reverse()) {
      try {
        await mod.shutdown();
      } catch (err) {
        console.error(`[ModuleManager] Failed shutting down ${mod.name}:`, err);
      }
    }
  }

  getAllCommands() {
    const all = [];
    for (const mod of this.#modules.values()) {
      all.push(...mod.getCommands());
    }
    return all;
  }
}
