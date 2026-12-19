// Per-server Discord webhook notifications (power events). Config is stored as JSON under storage/assistant/.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index';

const dir = path.join(config.paths.storageDir, 'assistant');
const EVENTS = ['start', 'stop', 'restart', 'kill'] as const;
export type AssistantEvent = (typeof EVENTS)[number];

export interface AssistantConfig {
    enabled: boolean;
    webhookUrl: string;
    events: AssistantEvent[];
}

const DEFAULTS: AssistantConfig = { enabled: false, webhookUrl: '', events: ['start', 'stop'] };

function fileFor(uuid: string): string {
    if (!/^[a-f0-9-]{36}$/i.test(uuid)) throw new Error('Invalid server id');
    return path.join(dir, `${uuid}.json`);
}

export function getAssistant(uuid: string): AssistantConfig {
    try {
        return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(fileFor(uuid), 'utf8')) };
    } catch {
        return { ...DEFAULTS };
    }
}

export function saveAssistant(uuid: string, input: Partial<AssistantConfig>): AssistantConfig {
    const url = String(input.webhookUrl || '').trim();
    if (url && !/^https:\/\/(discord(app)?\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) {
        throw new Error('Paste a Discord webhook URL (https://discord.com/api/webhooks/...).');
    }
    const events = Array.isArray(input.events) ? input.events.filter((e): e is AssistantEvent => (EVENTS as readonly string[]).includes(e)) : DEFAULTS.events;
    const next: AssistantConfig = { enabled: !!input.enabled && !!url, webhookUrl: url, events };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(fileFor(uuid), JSON.stringify(next, null, 2));
    return next;
}

const LABEL: Record<AssistantEvent, string> = {
    start: '🟢 Server is starting',
    stop: '🔴 Server is stopping',
    restart: '🟡 Server is restarting',
    kill: '⚫ Server was killed',
};

/** Fire-and-forget: never throws, never blocks the power request. */
export function notifyPower(uuid: string, serverName: string, event: AssistantEvent): void {
    try {
        const cfg = getAssistant(uuid);
        if (!cfg.enabled || !cfg.events.includes(event)) return;
        fetch(cfg.webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: 'Panel Assistant',
                content: `${LABEL[event]}: **${serverName}**`,
            }),
        }).catch(() => undefined);
    } catch {
        /* ignore */
    }
}
