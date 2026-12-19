// Paper version list + latest build download (PaperMC Fill v3, same API the installer uses).

const UA = 'Pterodactyl-Node/1.15.2 (https://pterodactyl.io)';

async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`PaperMC returned HTTP ${res.status}`);
    return (await res.json()) as T;
}

export async function listPaperVersions(): Promise<string[]> {
    const data = await getJson<{ versions: Record<string, string[]> }>('https://fill.papermc.io/v3/projects/paper');
    const all = Object.values(data.versions || {}).flat();
    return all.filter((v) => !/-(rc|pre|snapshot)/i.test(v));
}

export async function latestPaperDownload(version: string): Promise<string> {
    if (!/^[0-9][0-9.]{0,15}$/.test(version)) throw new Error('Invalid version');
    const builds = await getJson<Array<{ channel?: string; downloads?: Record<string, { url: string }> }>>(
        `https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(version)}/builds`
    );
    if (!Array.isArray(builds) || !builds.length) throw new Error(`No builds for ${version}`);
    const b = builds.find((x) => x.channel === 'STABLE') || builds[0];
    const url = b.downloads?.['server:default']?.url || Object.values(b.downloads || {})[0]?.url;
    if (!url) throw new Error('No server download for this build');
    if (new URL(url).hostname !== 'fill-data.papermc.io') throw new Error('Download host not allowed');
    return url;
}


/** Mojang profile lookup for whitelist/ops entries. */
export async function mojangProfile(name: string): Promise<{ id: string; name: string }> {
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('Invalid Minecraft username');
    const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`, { headers: { 'User-Agent': UA } });
    if (res.status === 404 || res.status === 204) throw new Error(`"${name}" Minecraft account नहीं मिला।`);
    if (!res.ok) throw new Error(`Mojang HTTP ${res.status}`);
    const j = (await res.json()) as { id: string; name: string };
    const raw = j.id;
    return { id: `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`, name: j.name };
}
