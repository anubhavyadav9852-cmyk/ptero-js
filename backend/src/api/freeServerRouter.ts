import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config/index';
import { db } from '../database/connection';
import { ensureCsrfCookie, formatApiError, requireAuth } from '../middleware/auth';
import { processManager } from '../processes/ServerProcessManager';
import { listPaperVersions } from '../services/versionService';

const router = Router();

/**
 * Fixed, server-side limits for the free server.
 * These values are NEVER read from the request body, so users cannot change them.
 */
const FREE_LIMITS = Object.freeze({
    memory: 2048, // MB
    cpu: 150, // percent
    disk: 5120, // MB
    swap: 0,
    io: 500,
    databases: 0,
    backups: 0,
    allocations: 0,
});

const SOFTWARE_LABELS: Record<string, string> = {
    paper: 'Paper',
    purpur: 'Purpur',
    vanilla: 'Vanilla',
    fabric: 'Fabric',
};
const ALLOWED_SOFTWARE = Object.keys(SOFTWARE_LABELS);

const SETTING_KEY = 'settings:freeserver:enabled';
const UA = 'Pterodactyl-Node/1.15.2 (https://pterodactyl.io)';

const createLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
        res.status(429).send('Too many attempts. Please try again later.');
    },
});

async function isFeatureEnabled(): Promise<boolean> {
    const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE `key` = ?', [SETTING_KEY]);
    const val = String(row?.value ?? '1').trim().toLowerCase();
    return !(val === '0' || val === 'false');
}

interface Eligibility {
    enabled: boolean;
    hasClaim: boolean;
    ownsServer: boolean;
    eligible: boolean;
    serverIdentifier: string | null;
}

async function getEligibility(userId: number): Promise<Eligibility> {
    const enabled = await isFeatureEnabled();
    const claim = await db.queryOne<{ id: number }>('SELECT id FROM free_server_claims WHERE user_id = ?', [userId]);
    const owned = await db.queryOne<{ uuidShort: string }>(
        'SELECT uuidShort FROM servers WHERE owner_id = ? ORDER BY id ASC LIMIT 1',
        [userId]
    );
    const hasClaim = Boolean(claim);
    const ownsServer = Boolean(owned);
    return {
        enabled,
        hasClaim,
        ownsServer,
        // Button/page only for users who have never claimed and own no server at all
        eligible: enabled && !hasClaim && !ownsServer,
        serverIdentifier: owned?.uuidShort || null,
    };
}

// ---------- Minecraft version lists (cached) ----------
const versionCache = new Map<string, { at: number; versions: string[] }>();
const VERSION_TTL_MS = 10 * 60 * 1000;

async function fetchJson<T>(url: string): Promise<T> {
    const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
}

async function loadVersions(software: string): Promise<string[]> {
    switch (software) {
        case 'paper':
            return listPaperVersions();
        case 'purpur': {
            const d = await fetchJson<{ versions: string[] }>('https://api.purpurmc.org/v2/purpur');
            return [...(d.versions || [])].reverse();
        }
        case 'vanilla': {
            const d = await fetchJson<{ versions: Array<{ id: string; type: string }> }>(
                'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
            );
            return d.versions.filter((v) => v.type === 'release').map((v) => v.id);
        }
        case 'fabric': {
            const d = await fetchJson<Array<{ version: string; stable: boolean }>>(
                'https://meta.fabricmc.net/v2/versions/game'
            );
            return d.filter((v) => v.stable).map((v) => v.version);
        }
        default:
            return [];
    }
}

async function getVersions(software: string): Promise<{ versions: string[]; verified: boolean }> {
    const cached = versionCache.get(software);
    if (cached && Date.now() - cached.at < VERSION_TTL_MS) {
        return { versions: cached.versions, verified: true };
    }
    try {
        const raw = await loadVersions(software);
        const versions = Array.from(new Set(raw.filter((v) => /^[0-9]+(\.[0-9]+){1,3}$/.test(v)))).slice(0, 80);
        if (versions.length) {
            versionCache.set(software, { at: Date.now(), versions });
            return { versions, verified: true };
        }
    } catch {
        // fall through to stale cache / empty
    }
    if (cached) return { versions: cached.versions, verified: true };
    return { versions: [], verified: false };
}

// ---------- Helpers ----------
async function siteName(): Promise<string> {
    const row = await db.queryOne<{ value: string }>("SELECT value FROM settings WHERE `key` = 'settings:app:name'");
    return row?.value || config.appName;
}

async function renderPage(
    req: Request,
    res: Response,
    status: number,
    view: { error?: string; form?: Record<string, string>; state: 'form' | 'claimed' | 'disabled'; serverIdentifier?: string | null }
) {
    const csrfToken = ensureCsrfCookie(req, res, true);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(status).render('free-server', {
        csrfToken,
        siteName: await siteName(),
        error: view.error || '',
        form: view.form || {},
        state: view.state,
        serverIdentifier: view.serverIdentifier || null,
        limits: FREE_LIMITS,
        softwareOptions: ALLOWED_SOFTWARE.map((id) => ({ id, label: SOFTWARE_LABELS[id] })),
    });
}

class UserFacingError extends Error {}

// ---------- Routes ----------
router.get('/api/free-server/status', requireAuth, async (req: Request, res: Response) => {
    const e = await getEligibility(req.user!.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ eligible: e.eligible });
});

router.get('/api/free-server/versions', requireAuth, async (req: Request, res: Response) => {
    const software = String(req.query.software || '').toLowerCase();
    if (!ALLOWED_SOFTWARE.includes(software)) {
        res.status(422).json(formatApiError(422, 'ValidationException', 'Unsupported software.'));
        return;
    }
    const { versions } = await getVersions(software);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({ software, versions });
});

router.get('/free-server', requireAuth, async (req: Request, res: Response) => {
    const e = await getEligibility(req.user!.id);
    if (!e.enabled) {
        await renderPage(req, res, 200, { state: 'disabled' });
        return;
    }
    if (!e.eligible) {
        await renderPage(req, res, 200, { state: 'claimed', serverIdentifier: e.serverIdentifier });
        return;
    }
    await renderPage(req, res, 200, { state: 'form', form: { software: 'paper', version: 'latest' } });
});

router.post('/free-server', requireAuth, createLimiter, async (req: Request, res: Response) => {
    const user = req.user!;
    const e = await getEligibility(user.id);
    if (!e.enabled) {
        await renderPage(req, res, 403, { state: 'disabled' });
        return;
    }
    if (!e.eligible) {
        await renderPage(req, res, 403, { state: 'claimed', serverIdentifier: e.serverIdentifier });
        return;
    }

    // Only name, software and version are read from the request. Everything else is fixed above.
    const name = String(req.body?.name ?? '').trim();
    const software = String(req.body?.software ?? '').toLowerCase();
    const version = String(req.body?.version ?? 'latest').trim();
    const form = { name, software, version };

    if (name.length < 3 || name.length > 40 || /[\u0000-\u001f\u007f<>]/.test(name)) {
        await renderPage(req, res, 422, {
            state: 'form',
            form,
            error: 'Server name must be 3-40 characters and cannot contain < or >.',
        });
        return;
    }
    if (!ALLOWED_SOFTWARE.includes(software)) {
        await renderPage(req, res, 422, { state: 'form', form, error: 'Please choose a valid server type.' });
        return;
    }
    if (version !== 'latest') {
        const { versions, verified } = await getVersions(software);
        const looksValid = /^[0-9]+(\.[0-9]+){1,3}$/.test(version);
        if (!looksValid || (verified && !versions.includes(version))) {
            await renderPage(req, res, 422, { state: 'form', form, error: 'Please choose a valid version.' });
            return;
        }
    }

    // Claim first: the UNIQUE(user_id) constraint makes double-clicks / parallel requests safe.
    try {
        await db.execute('INSERT INTO free_server_claims (user_id) VALUES (?)', [user.id]);
    } catch {
        await renderPage(req, res, 409, { state: 'claimed' });
        return;
    }

    let createdServerId = 0;
    let createdUuid = '';
    let createdShort = '';
    try {
        const node = await db.queryOne<any>('SELECT * FROM nodes WHERE id = 1');
        if (!node) throw new UserFacingError('No node is configured yet. Please contact the admin.');

        const egg = await db.queryOne<any>(
            `SELECT e.* FROM eggs e JOIN nests n ON n.id = e.nest_id
             WHERE n.name = 'Minecraft' AND e.software_type = ? ORDER BY e.id ASC LIMIT 1`,
            [software]
        );
        if (!egg) throw new UserFacingError('This server type is not available right now.');

        // Node capacity check so the free tier cannot overload the machine
        const used = await db.queryOne<{ mem: number; dsk: number }>(
            'SELECT COALESCE(SUM(memory), 0) AS mem, COALESCE(SUM(disk), 0) AS dsk FROM servers WHERE node_id = 1'
        );
        const overMem = Number(node.memory_overallocate);
        const overDisk = Number(node.disk_overallocate);
        const memCap = overMem < 0 ? Infinity : Number(node.memory) * (1 + Math.max(0, overMem) / 100);
        const diskCap = overDisk < 0 ? Infinity : Number(node.disk) * (1 + Math.max(0, overDisk) / 100);
        if (Number(used?.mem || 0) + FREE_LIMITS.memory > memCap || Number(used?.dsk || 0) + FREE_LIMITS.disk > diskCap) {
            throw new UserFacingError('Free servers are full right now. Please try again later.');
        }

        const uuid = crypto.randomUUID();
        const uuidShort = uuid.split('-')[0];

        // Pick a free allocation (port) and claim it atomically; retry if someone else grabbed it first
        for (let attempt = 0; attempt < 5 && !createdServerId; attempt++) {
            const alloc = await db.queryOne<any>(
                'SELECT * FROM allocations WHERE node_id = 1 AND server_id IS NULL ORDER BY port ASC LIMIT 1'
            );
            if (!alloc) throw new UserFacingError('No free ports are available right now. Please contact the admin.');

            const ins = await db.execute(
                `INSERT INTO servers (
                    uuid, uuidShort, node_id, name, description, status, skip_scripts, owner_id,
                    memory, swap, disk, io, cpu, oom_disabled, allocation_id, nest_id, egg_id,
                    startup, image, allocation_limit, database_limit, backup_limit, installed_at
                ) VALUES (?, ?, 1, ?, ?, 'installing', 0, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
                [
                    uuid,
                    uuidShort,
                    name,
                    'Free server',
                    user.id,
                    FREE_LIMITS.memory,
                    FREE_LIMITS.swap,
                    FREE_LIMITS.disk,
                    FREE_LIMITS.io,
                    FREE_LIMITS.cpu,
                    alloc.id,
                    egg.nest_id,
                    egg.id,
                    String(egg.startup),
                    'java:auto',
                    FREE_LIMITS.allocations,
                    FREE_LIMITS.databases,
                    FREE_LIMITS.backups,
                ]
            );
            const serverId = ins.insertId;
            const took = await db.execute('UPDATE allocations SET server_id = ? WHERE id = ? AND server_id IS NULL', [
                serverId,
                alloc.id,
            ]);
            if (took.affectedRows !== 1) {
                await db.execute('DELETE FROM servers WHERE id = ?', [serverId]);
                continue;
            }
            createdServerId = serverId;
            createdUuid = uuid;
            createdShort = uuidShort;
        }
        if (!createdServerId) throw new UserFacingError('Could not reserve a port. Please try again.');

        const eggVars = await db.query<any>('SELECT * FROM egg_variables WHERE egg_id = ?', [egg.id]);
        for (const ev of eggVars) {
            let val = ev.default_value;
            if (ev.env_variable === 'MINECRAFT_VERSION') val = version;
            await db.execute('INSERT INTO server_variables (server_id, variable_id, variable_value) VALUES (?, ?, ?)', [
                createdServerId,
                ev.id,
                val,
            ]);
        }

        fs.mkdirSync(path.join(config.paths.serversDir, createdUuid), { recursive: true });
        await db.execute('UPDATE free_server_claims SET server_id = ? WHERE user_id = ?', [createdServerId, user.id]);

        processManager.installServer(createdServerId).catch(() => {});
    } catch (err) {
        // Roll back so a failed attempt does not burn the user's one free server
        if (createdServerId) {
            await db.execute('UPDATE allocations SET server_id = NULL WHERE server_id = ?', [createdServerId]).catch(() => {});
            await db.execute('DELETE FROM server_variables WHERE server_id = ?', [createdServerId]).catch(() => {});
            await db.execute('DELETE FROM servers WHERE id = ?', [createdServerId]).catch(() => {});
        }
        await db.execute('DELETE FROM free_server_claims WHERE user_id = ?', [user.id]).catch(() => {});
        const msg = err instanceof UserFacingError ? err.message : 'Something went wrong while creating your server. Please try again.';
        await renderPage(req, res, err instanceof UserFacingError ? 503 : 500, { state: 'form', form, error: msg });
        return;
    }

    res.redirect(`/server/${createdShort}`);
});

export default router;
