// Admin-only helper: creates Minecraft SRV (+ node A) records on the admin's own Cloudflare zone.
import { db } from '../database/connection';

const K = {
    token: 'settings:cf:token',
    zone: 'settings:cf:zone',
    domain: 'settings:cf:domain',
    nodeIp: 'settings:cf:node_ip',
};

export interface CfConfig {
    token: string;
    zone: string;
    domain: string;
    nodeIp: string;
}

async function getKey(key: string): Promise<string> {
    const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE `key` = ?', [key]);
    return String(row?.value || '');
}

async function setKey(key: string, value: string): Promise<void> {
    const ex = await db.queryOne('SELECT id FROM settings WHERE `key` = ?', [key]);
    if (ex) await db.execute('UPDATE settings SET value = ? WHERE `key` = ?', [value, key]);
    else await db.execute('INSERT INTO settings (`key`, value) VALUES (?, ?)', [key, value]);
}

export async function getCfConfig(): Promise<CfConfig> {
    return {
        token: await getKey(K.token),
        zone: await getKey(K.zone),
        domain: await getKey(K.domain),
        nodeIp: await getKey(K.nodeIp),
    };
}

export async function saveCfConfig(input: Partial<CfConfig>): Promise<void> {
    if (input.token) await setKey(K.token, input.token.trim());
    if (input.zone !== undefined) await setKey(K.zone, input.zone.trim());
    if (input.domain !== undefined) await setKey(K.domain, input.domain.trim().toLowerCase());
    if (input.nodeIp !== undefined) await setKey(K.nodeIp, input.nodeIp.trim());
}

export function slugifyLabel(name: string): string {
    return String(name || '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
}

async function cf(cfg: CfConfig, method: string, pathPart: string, body?: unknown): Promise<any> {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfg.zone)}${pathPart}`, {
        method,
        headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!json?.success) {
        const msg = (json?.errors || []).map((e: any) => e.message).join('; ') || `HTTP ${res.status}`;
        throw new Error(msg);
    }
    return json;
}

export function isConfigured(cfg: CfConfig): boolean {
    return Boolean(cfg.token && cfg.zone && cfg.domain && cfg.nodeIp);
}

/** Ensure `node.<domain>` A record (DNS only) exists and points to nodeIp. */
export async function ensureNodeRecord(cfg: CfConfig): Promise<string> {
    const name = `node.${cfg.domain}`;
    const list = await cf(cfg, 'GET', `/dns_records?type=A&name=${encodeURIComponent(name)}`);
    const payload = { type: 'A', name, content: cfg.nodeIp, ttl: 1, proxied: false };
    const existing = list.result?.[0];
    if (existing) {
        if (existing.content !== cfg.nodeIp || existing.proxied) {
            await cf(cfg, 'PUT', `/dns_records/${existing.id}`, payload);
        }
    } else {
        await cf(cfg, 'POST', '/dns_records', payload);
    }
    return name;
}

/** Create or update the SRV record `_minecraft._tcp.<label>.<domain>` -> node:<port>. */
export async function upsertSrv(cfg: CfConfig, label: string, port: number): Promise<string> {
    const clean = slugifyLabel(label);
    if (!clean) throw new Error('Invalid name');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
    const fqdn = `_minecraft._tcp.${clean}.${cfg.domain}`;
    const data = { priority: 0, weight: 5, port, target: `node.${cfg.domain}` };
    const list = await cf(cfg, 'GET', `/dns_records?type=SRV&name=${encodeURIComponent(fqdn)}`);
    const payload = { type: 'SRV', name: fqdn, ttl: 1, data };
    const existing = list.result?.[0];
    if (existing) await cf(cfg, 'PUT', `/dns_records/${existing.id}`, payload);
    else await cf(cfg, 'POST', '/dns_records', payload);
    return `${clean}.${cfg.domain}`;
}
