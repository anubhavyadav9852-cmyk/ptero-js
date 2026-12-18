// Plugin search/resolve helpers backed by the public Modrinth API.
const API = 'https://api.modrinth.com/v2';
const USER_AGENT = 'ptero-js-plugin-installer/1.0 (panel)';

export const ALLOWED_LOADERS = ['paper', 'spigot', 'bukkit', 'purpur', 'folia', 'fabric', 'forge', 'neoforge', 'quilt'] as const;

async function mr<T = any>(path: string): Promise<T> {
    const res = await fetch(API + path, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Modrinth returned HTTP ${res.status}`);
    return (await res.json()) as T;
}

export interface PluginHit {
    id: string;
    slug: string;
    title: string;
    description: string;
    icon_url: string | null;
    author: string;
    downloads: number;
    categories: string[];
}

export async function searchPlugins(query: string, loader: string, mcVersion: string, offset: number): Promise<{ hits: PluginHit[]; total: number }> {
    const facets: string[][] = [['project_type:' + (['fabric', 'forge', 'neoforge', 'quilt'].includes(loader) ? 'mod' : 'plugin')]];
    // For Bukkit-family loaders, Modrinth lists plugins under several categories
    const family = ['paper', 'spigot', 'bukkit', 'purpur', 'folia'].includes(loader) ? ['paper', 'spigot', 'bukkit', 'purpur', 'folia'] : [loader];
    facets.push(family.map((l) => 'categories:' + l));
    if (mcVersion) facets.push(['versions:' + mcVersion]);
    const qs = new URLSearchParams({
        query,
        limit: '20',
        offset: String(Math.max(0, offset | 0)),
        index: query ? 'relevance' : 'downloads',
        facets: JSON.stringify(facets),
    });
    const data = await mr<any>('/search?' + qs.toString());
    return {
        total: Number(data.total_hits || 0),
        hits: (data.hits || []).map((h: any) => ({
            id: h.project_id,
            slug: h.slug,
            title: h.title,
            description: h.description,
            icon_url: h.icon_url || null,
            author: h.author,
            downloads: h.downloads,
            categories: h.display_categories || h.categories || [],
        })),
    };
}

export interface ResolvedFile {
    url: string;
    filename: string;
    version: string;
    size: number;
}

/** Find the newest matching release file for a project. */
export async function resolvePluginFile(projectId: string, loader: string, mcVersion: string): Promise<ResolvedFile> {
    if (!/^[A-Za-z0-9]{6,16}$/.test(projectId)) throw new Error('Invalid project id');
    const family = ['paper', 'spigot', 'bukkit', 'purpur', 'folia'].includes(loader) ? ['paper', 'spigot', 'bukkit', 'purpur', 'folia'] : [loader];
    const qs = new URLSearchParams({ loaders: JSON.stringify(family) });
    if (mcVersion) qs.set('game_versions', JSON.stringify([mcVersion]));
    const versions = await mr<any[]>(`/project/${projectId}/version?` + qs.toString());
    if (!versions.length) throw new Error(mcVersion ? `No version of this plugin supports ${mcVersion}.` : 'No compatible version found.');
    const pick = versions.find((v) => v.version_type === 'release') || versions[0];
    const file = (pick.files || []).find((f: any) => f.primary) || (pick.files || [])[0];
    if (!file) throw new Error('This version has no downloadable file.');
    let host = '';
    try {
        host = new URL(file.url).hostname;
    } catch {
        throw new Error('Invalid download URL');
    }
    if (host !== 'cdn.modrinth.com') throw new Error('Download host not allowed.');
    const filename = String(file.filename || '').replace(/[^A-Za-z0-9._+-]/g, '_');
    if (!/\.jar$/i.test(filename)) throw new Error('Only .jar files can be installed.');
    if (Number(file.size) > 100 * 1024 * 1024) throw new Error('File is larger than 100 MB.');
    return { url: file.url, filename, version: String(pick.version_number || ''), size: Number(file.size) };
}
