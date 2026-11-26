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

  async loadAll(db = null, bridge = null) {
    if (!fs.existsSync(this.#modulesDir)) return [];

    const folders = fs.readdirSync(this.#modulesDir, { withFileTypes: true })
      .filter((dirent) => dirent.isDirectory());

    for (const folder of folders) {
      const folderPath = path.join(this.#modulesDir, folder.name);
      const jsFiles = fs.readdirSync(folderPath).filter((f) => f.endsWith('.js'));

      for (const file of jsFiles) {
        const fileUrl = pathToFileURL(path.join(folderPath, file)).href;
        const imported = await import(fileUrl);

        if (imported.default && imported.default.prototype instanceof BaseModule) {
          const instance = new imported.default(db, bridge);
          await instance.init();
          this.#modules.set(instance.name, instance);
          console.log(`[ModuleManager] Loaded module: ${instance.name}`);
        }
      }
    }

    return Array.from(this.#modules.values());
  }

  registerAllEvents(client) {
    for (const mod of this.#modules.values()) {
      mod.registerEvents(client);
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