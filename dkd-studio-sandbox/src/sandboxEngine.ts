import {
  Files,
  DirectoryBackup,
  DirectoryBackupGateway,
  SandboxFileError,
  SandboxBackupError,
  type DirectoryBackupRecord,
  type DirectoryBackupGatewayBinding,
} from "@cloudflare/sandbox";
import {
  WORKSPACE_ROOT,
  IGNORED_WORKSPACE_DIRS,
  FORBIDDEN_PUBLISH_DIRS,
  DIRECTORY_BACKUP_EXCLUDES,
  computeSmartFileEdit,
  computeArchiveSha256Hex,
  type SmartEditOutcome,
} from "./sandboxSmartEdit";

export {
  Files,
  DirectoryBackup,
  DirectoryBackupGateway,
  SandboxFileError,
  SandboxBackupError,
  WORKSPACE_ROOT,
  IGNORED_WORKSPACE_DIRS,
  FORBIDDEN_PUBLISH_DIRS,
  DIRECTORY_BACKUP_EXCLUDES,
  computeSmartFileEdit,
  computeArchiveSha256Hex,
  type DirectoryBackupRecord,
  type DirectoryBackupGatewayBinding,
  type SmartEditOutcome,
};

export interface WorkspaceArchiveRecord {
  kind: "sandbox-sdk" | "tar-gz-sha256";
  sdkRecord?: DirectoryBackupRecord;
  r2Prefix?: string;
  r2Key?: string;
  sha256: string;
  size: number;
  createdAt: string;
}

function isSecretDotEnvFileName(name: string): boolean {
  return (
    name === ".env" ||
    (name.startsWith(".env.") && !name.endsWith(".example") && !name.endsWith(".sample"))
  );
}

const PUBLISH_MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Moteur de fichiers & sauvegarde R2 unifié autour de `@cloudflare/sandbox` 1.0.3 (`Files` + `DirectoryBackup`).
 * - Active automatiquement `Files` + `DirectoryBackup` natifs dès que `/usr/local/bin/sandbox-shim` est présent.
 * - Bascule automatiquement sur un pont Node 24 + archive `tar.gz` vérifiée SHA-256 lorsque le conteneur
 *   tourne sur `cloudflare/debian-trixie` déployé sans démon Docker local.
 */
export class SandboxWorkspaceEngine {
  private filesSdk: Files | null = null;
  private shimChecked = false;
  private hasShim = false;

  constructor(
    private readonly container: Container,
    private readonly r2Bucket?: R2Bucket,
    private readonly backupGateway?: DirectoryBackupGatewayBinding
  ) {}

  resetContainerState(): void {
    this.filesSdk = null;
    this.shimChecked = false;
    this.hasShim = false;
  }

  private async ensureShimProbed(): Promise<boolean> {
    if (this.shimChecked) return this.hasShim;
    this.shimChecked = true;
    try {
      const proc = await this.container.exec(
        ["sh", "-c", "[ -x /usr/local/bin/sandbox-shim ] && echo SHIM_OK || echo NO_SHIM"],
        { stdout: "pipe", stderr: "pipe" }
      );
      const out = await proc.output();
      const txt = new TextDecoder().decode(out.stdout);
      this.hasShim = out.exitCode === 0 && txt.includes("SHIM_OK");
      if (this.hasShim) {
        this.filesSdk = new Files(this.container);
      }
    } catch {
      this.hasShim = false;
      this.filesSdk = null;
    }
    return this.hasShim;
  }

  private async runNodeJson<T = any>(code: string, stdinPayload?: string): Promise<T> {
    const proc = await this.container.exec(["node", "-e", code], {
      cwd: WORKSPACE_ROOT,
      stdin: stdinPayload !== undefined ? "pipe" : undefined,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (stdinPayload !== undefined && proc.stdin) {
      const writer = proc.stdin.getWriter();
      await writer.write(new TextEncoder().encode(stdinPayload));
      await writer.close();
    }
    const out = await proc.output();
    if (out.exitCode !== 0) {
      const errTxt = new TextDecoder().decode(out.stderr).trim();
      throw new Error(errTxt || `Node helper exited with code ${out.exitCode}`);
    }
    return JSON.parse(new TextDecoder().decode(out.stdout) || "null") as T;
  }

  async readTextFile(
    cleanRelPath: string,
    maxChars = 300_000
  ): Promise<{ exists: boolean; content: string; size: number }> {
    if (await this.ensureShimProbed() && this.filesSdk) {
      try {
        const st = await this.filesSdk.stat(cleanRelPath, { cwd: WORKSPACE_ROOT });
        if (st.type !== "file") {
          return { exists: false, content: "", size: 0 };
        }
        const totalSize = Number(st.size);
        const res = await this.filesSdk.readFile(cleanRelPath, { cwd: WORKSPACE_ROOT });
        const text = await res.text();
        if (totalSize > maxChars) {
          return {
            exists: true,
            content: `${text.slice(0, maxChars)}\n... [tronqué >300Ko]`,
            size: totalSize,
          };
        }
        return { exists: true, content: text, size: totalSize };
      } catch (err) {
        if (SandboxFileError.is(err) && err.code === "ENOENT") {
          return { exists: false, content: "", size: 0 };
        }
      }
    }

    return this.runNodeJson(
      `const fs=require('fs'),path=require('path');
       const full=path.resolve('/workspace',${JSON.stringify(cleanRelPath)});
       if(!full.startsWith('/workspace/')||!fs.existsSync(full)){process.stdout.write(JSON.stringify({exists:false,content:'',size:0}));process.exit(0);}
       const st=fs.statSync(full);
       if(!st.isFile()){process.stdout.write(JSON.stringify({exists:false,content:'',size:0}));process.exit(0);}
       const raw=fs.readFileSync(full,'utf8');
       const content=st.size>${maxChars}?raw.slice(0,${maxChars})+'\\n... [tronqué >300Ko]':raw;
       process.stdout.write(JSON.stringify({exists:true,content,size:st.size}));`
    );
  }

  async writeTextFile(
    cleanRelPath: string,
    content: string
  ): Promise<{ ok: true; path: string; size: number }> {
    const str = String(content ?? "");
    const byteLen = new TextEncoder().encode(str).byteLength;

    if (await this.ensureShimProbed() && this.filesSdk) {
      const slashIdx = cleanRelPath.lastIndexOf("/");
      if (slashIdx > 0) {
        const parentDir = cleanRelPath.slice(0, slashIdx);
        await this.filesSdk.mkdir(parentDir, { cwd: WORKSPACE_ROOT, recursive: true });
      }
      await this.filesSdk.writeFile(cleanRelPath, str, { cwd: WORKSPACE_ROOT });
      return { ok: true, path: cleanRelPath, size: byteLen };
    }

    return this.runNodeJson(
      `const fs=require('fs'),path=require('path');
       const full=path.resolve('/workspace',${JSON.stringify(cleanRelPath)});
       if(!full.startsWith('/workspace/'))throw new Error('Forbidden path');
       const data=fs.readFileSync(0,'utf8');
       fs.mkdirSync(path.dirname(full),{recursive:true});
       fs.writeFileSync(full,data,'utf8');
       process.stdout.write(JSON.stringify({ok:true,path:${JSON.stringify(cleanRelPath)},size:Buffer.byteLength(data,'utf8')}));`,
      str
    );
  }

  async writeBinaryBytes(
    cleanRelPath: string,
    bytes: Uint8Array,
    base64Fallback?: string
  ): Promise<{ ok: true; path: string; size: number }> {
    if (await this.ensureShimProbed() && this.filesSdk) {
      const slashIdx = cleanRelPath.lastIndexOf("/");
      if (slashIdx > 0) {
        await this.filesSdk.mkdir(cleanRelPath.slice(0, slashIdx), {
          cwd: WORKSPACE_ROOT,
          recursive: true,
        });
      }
      await this.filesSdk.writeFile(cleanRelPath, bytes, { cwd: WORKSPACE_ROOT });
      return { ok: true, path: cleanRelPath, size: bytes.byteLength };
    }

    const b64 = base64Fallback ?? uint8ToBase64(bytes);
    return this.runNodeJson(
      `const fs=require('fs'),path=require('path');
       const full=path.resolve('/workspace',${JSON.stringify(cleanRelPath)});
       if(!full.startsWith('/workspace/'))throw new Error('Forbidden path');
       const buf=Buffer.from(fs.readFileSync(0,'utf8').trim(),'base64');
       fs.mkdirSync(path.dirname(full),{recursive:true});
       fs.writeFileSync(full,buf);
       process.stdout.write(JSON.stringify({ok:true,path:${JSON.stringify(cleanRelPath)},size:buf.length}));`,
      b64
    );
  }

  async removePath(cleanRelPath: string): Promise<void> {
    if (await this.ensureShimProbed() && this.filesSdk) {
      await this.filesSdk.remove(cleanRelPath, {
        cwd: WORKSPACE_ROOT,
        recursive: true,
        force: true,
      });
      return;
    }

    await this.runNodeJson(
      `const fs=require('fs'),path=require('path');
       const full=path.resolve('/workspace',${JSON.stringify(cleanRelPath)});
       if(!full.startsWith('/workspace/'))throw new Error('Forbidden path');
       fs.rmSync(full,{recursive:true,force:true});
       process.stdout.write('true');`
    );
  }

  async listWorkspaceFiles(cleanSubDir = ""): Promise<Array<{ path: string; size: number }>> {
    if (await this.ensureShimProbed() && this.filesSdk) {
      const out: Array<{ path: string; size: number }> = [];
      const walk = async (relDir: string): Promise<void> => {
        const target = relDir ? `${WORKSPACE_ROOT}/${relDir}` : WORKSPACE_ROOT;
        let entries;
        try {
          entries = await this.filesSdk!.readDirectory(target);
        } catch (err) {
          if (SandboxFileError.is(err) && err.code === "ENOENT") return;
          throw err;
        }
        for (const entry of entries) {
          if (IGNORED_WORKSPACE_DIRS.has(entry.name)) continue;
          if (isSecretDotEnvFileName(entry.name)) continue;
          const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
          if (entry.type === "directory") {
            await walk(childRel);
          } else if (entry.type === "file") {
            try {
              const st = await this.filesSdk!.stat(childRel, { cwd: WORKSPACE_ROOT });
              out.push({ path: childRel, size: Number(st.size) });
            } catch {}
          }
        }
      };
      await walk(cleanSubDir);
      out.sort((a, b) => a.path.localeCompare(b.path));
      return out;
    }

    return this.runNodeJson(
      `const fs=require('fs'),path=require('path');
       const IGNORED=new Set(${JSON.stringify(Array.from(IGNORED_WORKSPACE_DIRS))});
       const root=path.resolve('/workspace',${JSON.stringify(cleanSubDir)});
       const out=[];
       function walk(dir){
         if(!fs.existsSync(dir))return;
         for(const it of fs.readdirSync(dir,{withFileTypes:true})){
           if(IGNORED.has(it.name))continue;
           if(it.name==='.env'||(it.name.startsWith('.env.')&&!it.name.endsWith('.example')&&!it.name.endsWith('.sample')))continue;
           const full=path.join(dir,it.name);
           if(it.isDirectory())walk(full);
           else if(it.isFile()){
             const rel=path.relative('/workspace',full).replace(/\\\\/g,'/');
             out.push({path:rel,size:fs.statSync(full).size});
           }
         }
       }
       walk(root);
       out.sort((a,b)=>a.path.localeCompare(b.path));
       process.stdout.write(JSON.stringify(out));`
    );
  }

  async hydrateBatch(params: {
    files?: Record<string, string>;
    entries?: Array<{ path: string; content: string; isBinary: boolean }>;
    deletes?: string[];
  }): Promise<number> {
    const deletes = params.deletes || [];
    const entries: Array<{ path: string; content: string; isBinary: boolean }> =
      params.entries ||
      Object.entries(params.files || {}).map(([p, c]) => ({
        path: p,
        content: c,
        isBinary: false,
      }));

    if (entries.length === 0 && deletes.length === 0) return 0;

    if (await this.ensureShimProbed() && this.filesSdk) {
      for (const del of deletes) {
        await this.removePath(del).catch(() => {});
      }
      let hydrated = 0;
      for (const item of entries) {
        if (item.isBinary) {
          const bin = atob(item.content);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          await this.writeBinaryBytes(item.path, bytes, item.content);
        } else {
          await this.writeTextFile(item.path, item.content);
        }
        hydrated++;
      }
      return hydrated;
    }

    const res = await this.runNodeJson<{ hydrated: number }>(
      `const fs=require('fs'),path=require('path');
       const payload=JSON.parse(fs.readFileSync(0,'utf8'));
       for(const rel of (payload.deletes||[])){
         const full=path.resolve('/workspace',rel);
         if(full.startsWith('/workspace/')){try{fs.rmSync(full,{recursive:true,force:true});}catch{}}
       }
       let count=0;
       for(const it of (payload.entries||[])){
         const full=path.resolve('/workspace',it.path);
         if(!full.startsWith('/workspace/'))continue;
         fs.mkdirSync(path.dirname(full),{recursive:true});
         if(it.isBinary)fs.writeFileSync(full,Buffer.from(it.content,'base64'));
         else fs.writeFileSync(full,it.content,'utf8');
         count++;
       }
       process.stdout.write(JSON.stringify({hydrated:count}));`,
      JSON.stringify({ entries, deletes })
    );
    return Number(res?.hydrated || 0);
  }

  async exportTextSnapshot(): Promise<Record<string, string>> {
    return this.runNodeJson<Record<string, string>>(
      `const fs=require('fs'),path=require('path');
       const IGNORED=new Set(['node_modules','.git','dist','.vite','.next','__pycache__','.cache','package-lock.json','yarn.lock','pnpm-lock.yaml']);
       const files={};
       const MAX=10*1024*1024;
       function walk(dir){
         if(!fs.existsSync(dir))return;
         for(const it of fs.readdirSync(dir,{withFileTypes:true})){
           if(IGNORED.has(it.name))continue;
           if(it.name==='.env'||(it.name.startsWith('.env.')&&!it.name.endsWith('.example')&&!it.name.endsWith('.sample')))continue;
           const full=path.join(dir,it.name);
           if(it.isDirectory())walk(full);
           else if(it.isFile()){
             const st=fs.statSync(full);
             if(st.size>MAX)continue;
             const buf=fs.readFileSync(full);
             if(buf.includes(0))continue;
             const rel=path.relative('/workspace',full).replace(/\\\\/g,'/');
             files[rel]=buf.toString('utf8');
           }
         }
       }
       walk('/workspace');
       process.stdout.write(JSON.stringify(files));`
    );
  }

  async searchWorkspaceCode(
    query: string,
    cleanSubDir = ""
  ): Promise<{ matches: Array<{ path: string; line: number; text: string }>; total: number }> {
    return this.runNodeJson(
      `const fs=require('fs'),path=require('path');
       const IGNORED=new Set(['node_modules','.git','dist','.vite','__pycache__']);
       const q=JSON.parse(fs.readFileSync(0,'utf8')).query.toLowerCase();
       const root=path.resolve('/workspace',${JSON.stringify(cleanSubDir)});
       const matches=[];let total=0;
       function walk(dir){
         if(!fs.existsSync(dir))return;
         for(const it of fs.readdirSync(dir,{withFileTypes:true})){
           if(IGNORED.has(it.name))continue;
           if(it.name==='.env'||(it.name.startsWith('.env.')&&!it.name.endsWith('.example')&&!it.name.endsWith('.sample')))continue;
           const full=path.join(dir,it.name);
           if(it.isDirectory())walk(full);
           else if(it.isFile()){
             const st=fs.statSync(full);
             if(st.size>200000)continue;
             const buf=fs.readFileSync(full);
             if(buf.includes(0))continue;
             const rel=path.relative('/workspace',full).replace(/\\\\/g,'/');
             const lines=buf.toString('utf8').split(/\\r?\\n/);
             for(let i=0;i<lines.length;i++){
               if(lines[i].toLowerCase().includes(q)){
                 total++;
                 if(matches.length<40)matches.push({path:rel,line:i+1,text:lines[i].trim().slice(0,180)});
               }
             }
           }
         }
       }
       if(q)walk(root);
       process.stdout.write(JSON.stringify({matches,total}));`,
      JSON.stringify({ query: String(query || "") })
    );
  }

  async collectBuildAssets(
    outDir: string
  ): Promise<Array<{ path: string; base64: string; contentType: string; size: number }>> {
    if (await this.ensureShimProbed() && this.filesSdk) {
      const assets: Array<{ path: string; base64: string; contentType: string; size: number }> = [];
      let total = 0;
      const MAX_TOTAL = 40 * 1024 * 1024;
      const walk = async (relDir: string): Promise<void> => {
        const dirPath = relDir ? `${outDir}/${relDir}` : outDir;
        let entries;
        try {
          entries = await this.filesSdk!.readDirectory(dirPath);
        } catch {
          return;
        }
        for (const it of entries) {
          if (FORBIDDEN_PUBLISH_DIRS.has(it.name)) continue;
          if (it.name === ".env" || it.name.startsWith(".env.")) continue;
          if (/\.(?:sqlite|sqlite3|db|db-wal|db-shm)$/i.test(it.name)) continue;
          const childRel = relDir ? `${relDir}/${it.name}` : it.name;
          if (it.type === "directory") {
            await walk(childRel);
          } else if (it.type === "file") {
            const st = await this.filesSdk!.stat(childRel, { cwd: outDir });
            const size = Number(st.size);
            if (total + size > MAX_TOTAL) continue;
            const res = await this.filesSdk!.readFile(childRel, { cwd: outDir });
            const buf = new Uint8Array(await res.arrayBuffer());
            total += buf.byteLength;
            const dotIdx = childRel.lastIndexOf(".");
            const ext = dotIdx >= 0 ? childRel.slice(dotIdx).toLowerCase() : "";
            assets.push({
              path: childRel,
              base64: uint8ToBase64(buf),
              contentType: PUBLISH_MIME_BY_EXT[ext] || "application/octet-stream",
              size: buf.byteLength,
            });
          }
        }
      };
      await walk("");
      return assets;
    }

    return this.runNodeJson(
      `const fs=require('fs'),path=require('path');
       const root=${JSON.stringify(outDir)};
       const MIME=${JSON.stringify(PUBLISH_MIME_BY_EXT)};
       const FORBIDDEN=new Set(${JSON.stringify(Array.from(FORBIDDEN_PUBLISH_DIRS))});
       const assets=[];let total=0;const MAX_TOTAL=40*1024*1024;
       function walk(dir){
         if(!fs.existsSync(dir))return;
         for(const it of fs.readdirSync(dir,{withFileTypes:true})){
           if(FORBIDDEN.has(it.name))continue;
           if(it.name==='.env'||it.name.startsWith('.env.'))continue;
           if(/\\.(?:sqlite|sqlite3|db|db-wal|db-shm)$/i.test(it.name))continue;
           const full=path.join(dir,it.name);
           if(it.isDirectory())walk(full);
           else if(it.isFile()){
             const buf=fs.readFileSync(full);
             if(total+buf.length>MAX_TOTAL)continue;
             total+=buf.length;
             const rel=path.relative(root,full).replace(/\\\\/g,'/');
             const ext=path.extname(rel).toLowerCase();
             assets.push({path:rel,base64:buf.toString('base64'),contentType:MIME[ext]||'application/octet-stream',size:buf.length});
           }
         }
       }
       walk(root);
       process.stdout.write(JSON.stringify(assets));`
    );
  }

  /**
   * Sauvegarde atomique de `/workspace` vers R2 :
   *  - Mode `@cloudflare/sandbox` 1.0.3 (`DirectoryBackup` `tar+zstd/1` + SHA-256) lorsque `sandbox-shim` + `DirectoryBackupGateway` sont actifs.
   *  - Mode secours `tar.gz` + vérification SHA-256 sur `cloudflare/debian-trixie` sans démon Docker local.
   */
  async backupWorkspaceToR2(params: {
    userId: string;
    projectId: string;
    previousRecord?: WorkspaceArchiveRecord | null;
  }): Promise<WorkspaceArchiveRecord | null> {
    if (!this.r2Bucket || !params.userId || !params.projectId) return null;
    const prefix = `users/${params.userId}/dkd-studio/backups/${params.projectId}/`;

    if ((await this.ensureShimProbed()) && this.backupGateway && "interceptOutboundHttp" in this.container) {
      try {
        const dbk = new DirectoryBackup(
          this.container as unknown as Pick<Container, "exec" | "interceptOutboundHttp">,
          this.backupGateway,
          { binding: "BUCKET", prefix }
        );
        const rec = await dbk.backup({
          dir: WORKSPACE_ROOT,
          name: params.projectId,
          exclude: DIRECTORY_BACKUP_EXCLUDES,
        });
        if (params.previousRecord?.kind === "sandbox-sdk" && params.previousRecord.sdkRecord) {
          await dbk.delete(params.previousRecord.sdkRecord).catch(() => {});
        }
        return {
          kind: "sandbox-sdk",
          sdkRecord: rec,
          r2Prefix: prefix,
          sha256: rec.sha256,
          size: rec.size,
          createdAt: new Date().toISOString(),
        };
      } catch {
        // Repli transparent vers l'archive tar.gz vérifiée SHA-256
      }
    }

    const proc = await this.container.exec(
      [
        "tar",
        "-czf",
        "-",
        "--exclude=./node_modules",
        "--exclude=./.git",
        "--exclude=./dist",
        "--exclude=./.vite",
        "--exclude=./.next",
        "--exclude=./.env",
        "--exclude=./.env.local",
        "--exclude=./.env.production",
        "--exclude=./package-lock.json",
        "-C",
        WORKSPACE_ROOT,
        ".",
      ],
      { cwd: WORKSPACE_ROOT, stdout: "pipe", stderr: "pipe" }
    );
    const out = await proc.output();
    if (out.exitCode !== 0 || out.stdout.byteLength === 0 || out.stdout.byteLength > 35 * 1024 * 1024) {
      return null;
    }

    const bytes = new Uint8Array(out.stdout);
    const sha256 = await computeArchiveSha256Hex(bytes);
    const r2Key = `${prefix}latest.tar.gz`;
    await this.r2Bucket.put(r2Key, bytes, {
      httpMetadata: { contentType: "application/gzip" },
      customMetadata: { sha256, projectId: params.projectId },
    });

    return {
      kind: "tar-gz-sha256",
      r2Key,
      sha256,
      size: bytes.byteLength,
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Restauration atomique vérifiée SHA-256 de `/workspace` depuis R2 au démarrage à froid du conteneur.
   */
  async restoreWorkspaceFromR2(record: WorkspaceArchiveRecord): Promise<boolean> {
    if (!record) return false;

    if (
      record.kind === "sandbox-sdk" &&
      record.sdkRecord &&
      (await this.ensureShimProbed()) &&
      this.backupGateway &&
      "interceptOutboundHttp" in this.container
    ) {
      try {
        const dbk = new DirectoryBackup(
          this.container as unknown as Pick<Container, "exec" | "interceptOutboundHttp">,
          this.backupGateway,
          { binding: "BUCKET", prefix: record.r2Prefix }
        );
        await dbk.restore(record.sdkRecord, { dir: WORKSPACE_ROOT });
        return true;
      } catch {
        return false;
      }
    }

    if (record.kind === "tar-gz-sha256" && record.r2Key && this.r2Bucket) {
      const obj = await this.r2Bucket.get(record.r2Key);
      if (!obj) return false;
      const bytes = new Uint8Array(await obj.arrayBuffer());
      const actualSha = await computeArchiveSha256Hex(bytes);
      if (record.sha256 && actualSha !== record.sha256) {
        throw new Error(`Intégrité archive R2 invalide (SHA-256 attendu ${record.sha256}, reçu ${actualSha})`);
      }

      // Extraction atomique dans un dossier de staging avant copie dans /workspace
      const proc = await this.container.exec(
        [
          "sh",
          "-c",
          "rm -rf /tmp/dkd-restore-stage && mkdir -p /tmp/dkd-restore-stage /workspace && tar -xzf - -C /tmp/dkd-restore-stage && cp -a /tmp/dkd-restore-stage/. /workspace/ && rm -rf /tmp/dkd-restore-stage",
        ],
        { cwd: WORKSPACE_ROOT, stdin: "pipe", stdout: "pipe", stderr: "pipe" }
      );
      if (proc.stdin) {
        const writer = proc.stdin.getWriter();
        await writer.write(bytes);
        await writer.close();
      }
      const out = await proc.output();
      return out.exitCode === 0;
    }

    return false;
  }
}
