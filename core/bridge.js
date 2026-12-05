import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export class PolyglotBridge {
  #enginesDir;
  #defaultTimeoutMs;
  #maxOutputBytes;

  constructor({
    enginesDir = path.join(process.cwd(), 'engines'),
    defaultTimeoutMs = 15000,
    maxOutputBytes = 2 * 1024 * 1024,
  } = {}) {
    this.#enginesDir = enginesDir;
    this.#defaultTimeoutMs = defaultTimeoutMs;
    this.#maxOutputBytes = maxOutputBytes;
  }

  #resolveBinary(relativePath) {
    const isWin = process.platform === 'win32';
    const fullPath = path.join(this.#enginesDir, relativePath);

    if (isWin && !fullPath.endsWith('.exe') && fs.existsSync(`${fullPath}.exe`)) {
      return `${fullPath}.exe`;
    }

    if (!fs.existsSync(fullPath)) {
      throw new Error(`[PolyglotBridge] Engine binary not found: ${fullPath}`);
    }

    return fullPath;
  }

  #resolvePythonInterpreter() {
    const isWin = process.platform === 'win32';
    const venvPython = isWin
      ? path.join(this.#enginesDir, 'python', '.venv', 'Scripts', 'python.exe')
      : path.join(this.#enginesDir, 'python', '.venv', 'bin', 'python');

    if (fs.existsSync(venvPython)) {
      return venvPython;
    }

    return isWin ? 'python' : 'python3';
  }

  runBinary(relativeBinaryPath, payload = {}, options = {}) {
    const binaryPath = this.#resolveBinary(relativeBinaryPath);
    return this.#executeProcess(binaryPath, options.args || [], payload, {
      toolName: path.basename(relativeBinaryPath),
      ...options,
    });
  }

  runPython(relativeScriptPath, payload = {}, options = {}) {
    const scriptPath = path.join(this.#enginesDir, 'python', relativeScriptPath);
    if (!fs.existsSync(scriptPath)) {
      throw new Error(`[PolyglotBridge] Python script not found: ${scriptPath}`);
    }

    const pythonBin = this.#resolvePythonInterpreter();
    const args = [scriptPath, ...(options.args || [])];

    return this.#executeProcess(pythonBin, args, payload, {
      toolName: path.basename(relativeScriptPath),
      ...options,
    });
  }

  #executeProcess(command, args, payload, { toolName, timeoutMs, cwd }) {
    const effectiveTimeout = timeoutMs ?? this.#defaultTimeoutMs;
    const startTime = Date.now();

    return new Promise((resolve) => {
      let stdoutChunks = [];
      let stderrChunks = [];
      let totalStdoutBytes = 0;
      let settled = false;

      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          tool: toolName,
          duration_ms: Date.now() - startTime,
          ...result,
        });
      };

      const child = spawn(command, args, {
        cwd: cwd || this.#enginesDir,
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish({
          ok: false,
          data: null,
          error: `Execution timed out after ${effectiveTimeout}ms`,
        });
      }, effectiveTimeout);

      child.stdout.on('data', (chunk) => {
        totalStdoutBytes += chunk.length;
        if (totalStdoutBytes > this.#maxOutputBytes) {
          child.kill('SIGKILL');
          finish({
            ok: false,
            data: null,
            error: `Output exceeded max buffer limit (${this.#maxOutputBytes} bytes)`,
          });
          return;
        }
        stdoutChunks.push(chunk);
      });

      child.stderr.on('data', (chunk) => {
        stderrChunks.push(chunk);
      });

      child.on('error', (err) => {
        finish({
          ok: false,
          data: null,
          error: `Failed to spawn process: ${err.message}`,
        });
      });

      child.on('close', (code) => {
        const rawStdout = Buffer.concat(stdoutChunks).toString('utf-8').trim();
        const rawStderr = Buffer.concat(stderrChunks).toString('utf-8').trim();

        if (code !== 0) {
          finish({
            ok: false,
            data: null,
            error: rawStderr || `Process exited with code ${code}`,
          });
          return;
        }

        if (!rawStdout) {
          finish({
            ok: false,
            data: null,
            error: 'Engine returned empty stdout',
          });
          return;
        }

        try {
          const parsed = JSON.parse(rawStdout);
          finish({
            ok: parsed.ok ?? true,
            data: parsed.data ?? parsed,
            error: parsed.error ?? null,
          });
        } catch (parseErr) {
          finish({
            ok: false,
            data: null,
            error: `Invalid JSON from engine: ${parseErr.message}`,
          });
        }
      });

      child.stdin.on('error', () => {});

      try {
        child.stdin.write(JSON.stringify(payload));
        child.stdin.end();
      } catch (stdinErr) {
        child.kill('SIGKILL');
        finish({
          ok: false,
          data: null,
          error: `Failed writing payload to stdin: ${stdinErr.message}`,
        });
      }
    });
  }
}