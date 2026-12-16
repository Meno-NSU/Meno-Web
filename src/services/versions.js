export const MENON_10 = 'menon-1.0';
export const MENON_11 = 'menon-1.1';
export const RAGU = 'ragu';

const LLM_NAMES = new Map([
  ['gemma-4-12B-it', 'Gemma 4 12B'],
  ['gemma-4-26B-A4B-it', 'Gemma 4 26B'],
]);

export function knownLlmName(id) {
  return LLM_NAMES.get(id);
}

// The versions in the menu, best first. A version not named here comes after them, and a legacy one comes last.
const VERSION_ORDER = [RAGU, MENON_11];
export const LEGACY_VERSIONS = new Set([MENON_10]);

// These are the existing API ids. Only ordinary chat groups them by stand.
// Arena keeps distinct eligible ids, and historic answers keep the original catalogue.
const PRIMARY = 'gemma-4-26B-A4B-it';
const RESERVE = 'gemma-4-12B-it';
const CHAT_ROUTES = [RAGU, MENON_11, MENON_10].map((stand) =>
  [PRIMARY, RESERVE].map((llm) => stand === MENON_10 ? llm : `${llm}@${stand}`),
);

export function primaryForReserve(id) {
  return CHAT_ROUTES.find(([, reserve]) => reserve === id)?.[0];
}

// What a chat starts in when the person has not picked a model: the first of these that is listed, usable and
// available, else the first of them that is listed and usable. A choice names a version and, optionally, its model.
export const DEFAULT_CHOICES = [
  { standId: RAGU, llmId: PRIMARY },
  { standId: RAGU, llmId: RESERVE },
  { standId: MENON_11, llmId: PRIMARY },
  { standId: MENON_11, llmId: RESERVE },
  { standId: MENON_10 },
];

export const BUILTIN_VERSION_KEYS = {
  'menon-1.0': 'versionMenon10',
  'menon-1.1': 'versionMenon11',
  ragu: 'versionRagu',
};

export function describeEntry(entry) {
  const id = entry.id;
  if (entry.stand_id) {
    const suffix = '@' + entry.stand_id;
    const llmId = entry.llm_id ?? (id.endsWith(suffix) ? id.slice(0, -suffix.length) : id);
    return {
      standId: entry.stand_id,
      standName: entry.stand_name ?? entry.backend_name ?? entry.stand_id,
      llmId,
      llmName: entry.llm_name ?? (entry.display_name || llmId),
    };
  }
  let standId = MENON_10;
  let llmId = id;
  const at = id.lastIndexOf('@');
  if (at > 0) {
    const suffix = id.slice(at + 1);
    if (VERSION_ORDER.includes(suffix) || entry.provider === 'external') {
      standId = suffix;
      llmId = id.slice(0, at);
    }
  }
  return {
    standId,
    standName: entry.stand_name ?? entry.backend_name ?? standId,
    llmId,
    llmName: entry.llm_name ?? (standId === MENON_11 ? llmId : entry.display_name || llmId),
  };
}

export function groupByVersion(models) {
  const groups = new Map();
  for (const entry of models) {
    const d = describeEntry(entry);
    let group = groups.get(d.standId);
    if (!group) {
      group = { standId: d.standId, standName: d.standName, entries: [] };
      groups.set(d.standId, group);
    }
    group.entries.push(entry);
  }
  const rank = (group) => {
    const at = VERSION_ORDER.indexOf(group.standId);
    if (at >= 0) return at;
    return VERSION_ORDER.length + (LEGACY_VERSIONS.has(group.standId) ? 1 : 0);
  };
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}

export function versionName(group, t) {
  const key = BUILTIN_VERSION_KEYS[group.standId];
  return key ? t(key) : group.standName;
}

export function versionModelName(entry) {
  if (!Object.hasOwn(BUILTIN_VERSION_KEYS, entry.standId)) return entry.llmName;
  return knownLlmName(entry.llmId) ?? entry.llmName;
}

export function versionModelLabel(entry, t) {
  return [versionName(entry, t), versionModelName(entry)].filter(Boolean).join(' · ');
}

// Keep the full catalogue for historical labels, but don't route new turns to retired versions.
export function chatModels(catalog) {
  return catalog.filter(m => !LEGACY_VERSIONS.has(describeEntry(m).standId));
}

export const isUsable = (entry) => !entry.requires_auth;

export const isAvailable = (entry) => (entry.status?.state ?? 'available') === 'available';

// What a models list shows: its ids and each one's state. Two lists with the same
// signature render the same picker, so a refresh that changes neither keeps the old list.
export function modelsSignature(models) {
  return (models || [])
    .map((m) => `${m.id}:${m.status?.state ?? 'available'}:${m.status?.until ?? ''}:${m.requires_auth ? 1 : 0}`)
    .sort()
    .join(',');
}

export function rememberVersions(known, models) {
  for (const entry of models) known.set(entry.id, describeEntry(entry).standId);
}

function firstUsable(entries) {
  const usable = entries.filter(isUsable);
  return usable.find(isAvailable) ?? usable[0];
}

// Re-evaluate on every catalogue change. A saved 12B id (including one from
// an outage) names the same stand and must not pin subsequent turns to the reserve.
export function chatCatalog(entries) {
  const byId = new Map(entries.map((m) => [m.id, m]));
  const routes = new Map();
  for (const ids of CHAT_ROUTES) {
    const target = firstUsable(ids.map((id) => byId.get(id)).filter(Boolean));
    if (target) {
      for (const id of ids) routes.set(id, target.id);
    }
  }
  return {
    models: entries.filter((m) => !routes.has(m.id) || routes.get(m.id) === m.id),
    routes,
  };
}

export function defaultModelId(entries) {
  const { models } = chatCatalog(entries);
  return defaultFromOptions(models);
}

function defaultFromOptions(models) {
  const usable = (choice) => models.filter((m) => {
    const d = describeEntry(m);
    return isUsable(m) && d.standId === choice.standId && (!choice.llmId || d.llmId === choice.llmId);
  });
  for (const choice of DEFAULT_CHOICES) {
    const ready = usable(choice).find(isAvailable);
    if (ready) return ready.id;
  }
  for (const choice of DEFAULT_CHOICES) {
    const listed = usable(choice)[0];
    if (listed) return listed.id;
  }
  return firstUsable(models)?.id ?? '';
}

// Resolve built-in Gemma choices using the current route for their stand.
// Keep other usable picks, then try the same stand before falling back to the default.
export function fallbackModelId(entries, currentId, known) {
  if (!entries.length) return currentId;
  const { models, routes } = chatCatalog(entries);
  if (!currentId) return defaultFromOptions(models);
  if (routes.has(currentId)) return routes.get(currentId);
  const current = models.find((m) => m.id === currentId);
  if (current && isUsable(current)) return currentId;

  const groups = groupByVersion(models);
  let standId = known.get(currentId);
  if (!standId && current) standId = describeEntry(current).standId;
  if (!standId) {
    const at = currentId.lastIndexOf('@');
    const suffix = at >= 0 ? currentId.slice(at + 1) : '';
    // A version we know of counts even while it is not listed (a stand not reached yet after a restart): its
    // model then goes to the default, not to Менон 1.0.
    if (suffix && (groups.some((g) => g.standId === suffix) || VERSION_ORDER.includes(suffix))) standId = suffix;
  }
  if (!standId) standId = MENON_10;

  const inVersion = groups.find((g) => g.standId === standId);
  const own = inVersion && firstUsable(inVersion.entries);
  if (own) return own.id;
  return defaultFromOptions(models);
}
