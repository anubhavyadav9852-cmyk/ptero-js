// Admin-only helper: creates/deletes DNS records on the admin's own Cloudflare zone.
import { db } from '../database/connection';

export interface DomainConfig {
    token: string;
    zoneId: string;
    baseDomain: string;
    publicIp: string;
}

const KEYS = { token: 'settings:domains:cf_token', zoneId: 'settings:domains:cf_zone', baseDomain: 'settings:domains:base', publicIp: 'settings:domains:ip' };

async function getSetting(key: string): Promise<string> {
    const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE `key` = ?', [key]);
    return String(row?.value ?? '');
}

export async function setSetting(key: string, value: string): Promise<void> {
    const exists = await db.queryOne('SELECT id FROM settings WHERE `key` = ?', [key]);
    if (exists) await db.execute('UPDATE settings SET value = ? WHERE `key` = ?', [value, key]);
    else await db.execute('INSERT INTO settings (`key`, value) VALUES (?, ?)', [key, value]);
}

export async function getDomainConfig(): Promise<DomainConfig> {
    return {
        token: await getSetting(KEYS.token),
        zoneId: await getSetting(KEYS.zoneId),
        baseDomain: await getSetting(KEYS.baseDomain),
        publicIp: await getSetting(KEYS.publicIp),
    };
}

export async function saveDomainConfig(input: { token?: string; zoneId: string; baseDomain: string; publicIp: string }): Promise<void> {
    if (!/^[a-f0-9]{32}$/i.test(input.zoneId)) throw new Error('Zone ID 32 अक्षरों का hex होना चाहिए (Cloudflare → Overview में मिलता है)।');
    if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(input.baseDomain)) throw new Error('Base domain सही नहीं है (जैसे example.org)।');
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(input.publicIp)) throw new Error('Public IP सही नहीं है।');
    if (input.token) await setSetting(KEYS.token, input.token.trim());
    await setSetting(KEYS.zoneId, input.zoneId.trim());
    await setSetting(KEYS.baseDomain, input.baseDomain.trim().toLowerCase());
    await setSetting(KEYS.publicIp, input.publicIp.trim());
}

async function cf<T = any>(cfg: DomainConfig, method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${cfg.zoneId}${path}`, {
        method,
        headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
        const msg = json?.errors?.[0]?.message || `Cloudflare HTTP ${res.status}`;
        throw new Error(msg);
    }
    return json.result as T;
}

export function cleanSubdomain(v: string): string {
    const s = String(v || '').trim().toLowerCase();
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) throw new Error('Subdomain में सिर्फ a-z, 0-9 और - हो सकता है।');
    return s;
}

/** Creates A (+ SRV when the server port is not 25565). Returns the FQDN and record ids. */
export async function createServerDomain(sub: string, port: number): Promise<{ fqdn: string; a: string; srv: string | null }> {
    const cfg = await getDomainConfig();
    if (!cfg.token || !cfg.zoneId || !cfg.baseDomain || !cfg.publicIp) throw new Error('पहले ऊपर Cloudflare settings सेव करो।');
    const fqdn = `${cleanSubdomain(sub)}.${cfg.baseDomain}`;
    const a = await cf<{ id: string }>(cfg, 'POST', '/dns_records', { type: 'A', name: fqdn, content: cfg.publicIp, ttl: 1, proxied: false });
    let srv: string | null = null;
    if (port !== 25565) {
        try {
            const r = await cf<{ id: string }>(cfg, 'POST', '/dns_records', {
                type: 'SRV',
                name: `_minecraft._tcp.${fqdn}`,
                ttl: 1,
                data: { priority: 0, weight: 5, port, target: fqdn },
            });
            srv = r.id;
        } catch (err) {
            await cf(cfg, 'DELETE', `/dns_records/${a.id}`).catch(() => undefined);
            throw err;
        }
    }
    return { fqdn, a: a.id, srv };
}

export async function deleteRecords(ids: Array<string | null>): Promise<void> {
    const cfg = await getDomainConfig();
    for (const id of ids) {
        if (id && /^[a-f0-9]{32}$/i.test(id)) await cf(cfg, 'DELETE', `/dns_records/${id}`).catch(() => undefined);
    }
}

export async function recordMap(): Promise<Record<string, { a: string; srv: string | null }>> {
    const rows = await db.query<any>("SELECT `key`, value FROM settings WHERE `key` LIKE 'domains:rec:%'");
    const out: Record<string, { a: string; srv: string | null }> = {};
    for (const r of rows) {
        try {
            out[String(r.key).replace('domains:rec:', '')] = JSON.parse(String(r.value));
        } catch {
            /* ignore */
        }
    }
    return out;
}
