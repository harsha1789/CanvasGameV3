const fs = require('fs');
const path = require('path');

function sanitizeUrl(raw) {
  let url = String(raw || '').trim();
  url = url.replace(/%22/gi, '');
  url = url.replace(/"+$/g, '');
  url = url.replace(/\?vertical=casino\/\?freePlay=true/gi, '?vertical=casino&freePlay=true');
  url = url.replace(/\?vertical=casino\/\?freeplay=true/gi, '?vertical=casino&freePlay=true');
  return url;
}

function slugFromUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    return last.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  } catch {
    return '';
  }
}

function inferCategory(name, url) {
  const t = `${name} ${url}`.toLowerCase();
  if (/(roulette|blackjack|poker|sic-bo)/.test(t)) return 'table-game';
  if (/(flyx|fly-x|launchx|aviator|mines|dice|plinball|rock-paper-scissors|whack-the-bell|spin-and-win|soccer striker)/.test(t)) return 'crash-games';
  if (/live/.test(t)) return 'live-casino';
  return 'slots';
}

function lobbyPathForCategory(category) {
  if (category === 'table-game') return '/lobby/casino-games/table-games';
  if (category === 'crash-games') return '/lobby/casino-games';
  if (category === 'live-casino') return '/Livegames';
  return '/lobby/casino-games/slots';
}

function parseRaw(raw) {
  const lines = raw.split(/\r?\n/);
  const names = [];
  const links = [];
  for (const line of lines) {
    const nameMatch = line.match(/"game_name"\s*:\s*"([^"]+)"/i);
    if (nameMatch) {
      names.push(nameMatch[1].trim());
      continue;
    }
    if (line.includes('"free_play_link"')) {
      const linkMatch = line.match(/https?:\/\/[^\s",]+/i);
      if (linkMatch) links.push(sanitizeUrl(linkMatch[0]));
    }
  }

  const cleanList = [];
  const pipelineGames = [];
  const seen = new Set();
  const total = Math.min(names.length, links.length);

  for (let i = 0; i < total; i++) {
    const game_name = names[i];
    const free_play_link = links[i];
    if (!game_name || !free_play_link) continue;

    const id = slugFromUrl(free_play_link) || `ggl-${i + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const category = inferCategory(game_name, free_play_link);
    cleanList.push({ game_name, free_play_link });
    pipelineGames.push({
      id,
      name: game_name,
      category,
      lobbyPath: lobbyPathForCategory(category),
      directUrl: free_play_link,
      external: true,
      provider: 'GGL',
      gameType: 'canvas'
    });
  }

  return { cleanList, pipelineGames, parsedNames: names.length, parsedLinks: links.length };
}

function main() {
  const root = process.cwd();
  const inputPath = path.resolve(root, 'tmp', 'ggl-raw.json');
  const raw = fs.readFileSync(inputPath, 'utf8');
  const out = parseRaw(raw);

  fs.mkdirSync(path.resolve(root, 'tmp'), { recursive: true });
  fs.mkdirSync(path.resolve(root, 'config'), { recursive: true });

  fs.writeFileSync(path.resolve(root, 'config', 'ggl-provider-clean.json'), JSON.stringify(out.cleanList, null, 2));
  fs.writeFileSync(path.resolve(root, 'tmp', 'pipeline-games.json'), JSON.stringify(out.pipelineGames, null, 2));

  console.log(`parsed_names=${out.parsedNames}`);
  console.log(`parsed_links=${out.parsedLinks}`);
  console.log(`pipeline_games=${out.pipelineGames.length}`);
}

main();
