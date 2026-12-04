const CORE_WORDS = (
  'a about above across act action active actually add address admit adopt adult affect after again against age agency agent ago agree ahead air all allow almost alone along already also although always am among amount an and anger animal another answer any anyone anything appear appearance apple apply approach area argue arm around arrange arrive art article artist as ask assume at attack attention attorney audience author authority available avoid away ' +
  'baby back bad bag ball bank bar base basic basically be bear beat beautiful because become bed before begin behavior behind believe benefit best better between beyond big bill billion bit black blood blue board body book born both box boy break bring brother budget build building bullet business but buy by ' +
  'call camera campaign can cancer candidate capital car card care career carry case catch cause cell center central century certain certainly chair challenge chance change character charge check child choice choose church citizen city civil claim class clear clearly close coach cold collection college color combine come commercial common community company compare computer concern condition conference congress consider consumer contain continue control cost could country couple course court cover create crime cultural culture cup current customer cut ' +
  'dark data daughter day dead deal death debate decade decide decision deep defense degree democrat democratic describe design despite detail determine develop development die difference different difficult dinner direction director discover discuss discussion disease do doctor dog door down draw dream drive drop drug during ' +
  'each early east easy eat economic economy edge education effect effort eight either election else employee end energy enjoy enough enter entire environment environmental especially establish even evening event ever every everybody everyone everything evidence exactly example executive exist expect experience expert explain eye ' +
  'face fact factor fail fall family far fast father fear federal feel feeling few field fight figure fill film final finally financial find fine finger finish fire firm first fish five floor fly focus follow food foot for force foreign forget form formal former forward four free friend from front full fund future ' +
  'game garden garment gas general generation get girl give glass go goal good government great green ground group grow growth guess gun guy ' +
  'hair half hand hang happen happy hard have he head health hear heart heat heavy help her here herself high him himself his history hit hold home hope hospital hot hotel hour house how however huge human hundred husband ' +
  'i idea identify if image imagine impact important improve in include including increase indeed indicate individual industry information inside instead institution interest interesting international interview into investment involve issue it item its itself ' +
  'jeans job join just keep key kid kill kind kitchen know knowledge ' +
  'land language large last late later laugh law lawyer lay lead leader learn least leave left leg legal less let letter level lie life light like likely line list listen little live local long look lose loss lot love low ' +
  'machine magazine main maintain major majority make man manage management manager many market marriage material matter may maybe me mean measure media medical meet meeting member memory mention message method middle might military million mind minute miss mission model modern moment money month more morning most mother mouth move movement movie mr mrs much music must my myself ' +
  'name nation national natural nature navy near nearly necessary need network never new news newspaper next nice night no none nor north not note nothing notice now number ' +
  'occur of off offer office officer official often oh oil ok old on once one only onto open operation opportunity option or order organization other others our out outside over own owner ' +
  'page pain painting paper parent part participant particular particularly partner party pass past patient pattern pay peace people per perform performance perhaps period person personal phone physical pick picture piece place plan plant play player please pm point police policy political politics poor popular population position positive possible power practice prepare present president pressure pretty prevent price private probably problem process produce product production professional professor program project property protect prove provide public pull purpose push put ' +
  'quality question quick quickly quite ' +
  'race radio raise range rate rather reach read ready real reality realize really reason receive recent recently recognize record red reduce reflect region relate relationship religious remain remember remove report represent republican require research resource respond response responsibility rest result return reveal rich right rise risk road rock role room rule run ' +
  'safe same save say scene school science scientist score sea season seat second section security see seek seem sell send senior sense series serious serve service set seven several shake share she shoot short shot should shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile so social society soldier some somebody someone something sometimes son song soon sort sound source south southern space speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success successful such suddenly suffer suggest summer support sure surface system ' +
  'table take talk task tax teach teacher team technology television tell ten tend term test than thank that the their them themselves then theory there these they thing think third this those though thought thousand threat three through throughout throw thus time to today together tonight too top total touch toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn tv two type ' +
  'under understand unit until up upon us use usually ' +
  'value various very victim view violence visit voice vote ' +
  'wait walk wall want war watch water way we weapon wear week weight well west western what whatever when where whether which while white who whole whom whose why wide wife will win wind window wish with within without woman wonder word work worker world worry would write writer wrong ' +
  'yard yeah year yes yesterday yet you young your yourself ' +
  'attribute attributes avatar button color colors collar cotton cuff cuffs degrade degraded distressed draft dye fabric female fit fix front fun grammeron hem highlight highlights hump intent jacket knit lifelike male meaning mesh natural orange paragraph pocket pockets pose posture proportions rear realistic refine refined render rendered sample sclerosis seam seams sentence sleeve sleeves spine stitch stitched suggested suggests synonym synonyms texture torso typo typos underline underlined underlining wash washed zip zipper ' +
  'am is are was were be been being have has had do does did done say said says go goes went gone get gets got gotten make makes made know knows knew known think thinks thought take takes took taken see sees saw seen come comes came want wants look looks use uses find finds found give gives gave given tell tells told work works call calls try tries ask asks need needs feel feels felt become becomes became leave leaves left put puts mean means meant keep keeps kept let lets begin begins began begun seem seems help helps talk talks turn turns start starts show shows showed shown hear hears heard play plays run runs ran move moves like likes live lives believe believes hold holds held bring brings brought happen happens write writes wrote written provide provides sit sits sat stand stands stood lose loses lost pay pays paid meet meets met include includes continue continues set sets learn learns change changes lead leads led understand understands understood watch watches follow follows stop stops create creates speak speaks spoke spoken read reads allow allows add adds spend spends spent grow grows grew grown open opens walk walks win wins won offer offers remember remembers love loves consider considers appear appears buy buys bought wait waits serve serves die dies died send sends sent expect expects build builds built stay stays fall falls fell fallen cut cuts reach reaches kill kills remain remains eat eats ate eaten'
).split(/\s+/);

const BASE_SET = new Set(CORE_WORDS);
const DICT_SET = new Set(CORE_WORDS);

for (const w of BASE_SET) {
  if (w.length < 3) continue;
  DICT_SET.add(`${w}s`);
  if (/(?:s|x|z|ch|sh)$/.test(w)) {
    DICT_SET.add(`${w}es`);
  }
  if (w.endsWith('e')) {
    DICT_SET.add(`${w}d`);
    DICT_SET.add(`${w}r`);
    DICT_SET.add(`${w}rs`);
    if (w.length > 3 && !w.endsWith('ee')) {
      DICT_SET.add(`${w.slice(0, -1)}ing`);
    }
  } else {
    DICT_SET.add(`${w}ed`);
    DICT_SET.add(`${w}ing`);
    DICT_SET.add(`${w}ly`);
  }
}

export const FUZZY_SHORTCUTS: Record<string, string[]> = {
  ple: ['please'],
  pls: ['please'],
  plz: ['please'],
  th: ['the'],
  tha: ['the', 'that'],
  yu: ['you'],
  befor: ['before'],
  yestarday: ['yesterday'],
  yesterady: ['yesterday'],
  publically: ['publicly'],
  mace: ['make'],
  macke: ['make'],
  loke: ['look'],
  luk: ['look'],
  nise: ['nice'],
  beter: ['better'],
  positon: ['position'],
  deskraibed: ['described'],
  ererlietr: ['earlier'],
  refin: ['refine'],
  degratet: ['degraded', 'distressed'],
  sicx: ['six', 'sixth', 'sick'],
  dey: ['day', 'they'],
  wa: ['we', 'was', 'way'],
  dant: ["don't", 'want', "can't"],
  hav: ['have'],
  eni: ['any'],
};

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
      }
    }
  }
  return dp[m][n];
}

export function isKnownEnglishWord(lowerWord: string): boolean {
  return DICT_SET.has(lowerWord);
}

export function suggestEnglishSpelling(lowerWord: string): string[] {
  if (Object.prototype.hasOwnProperty.call(FUZZY_SHORTCUTS, lowerWord)) {
    return FUZZY_SHORTCUTS[lowerWord];
  }

  const maxDist = lowerWord.length <= 4 ? 1 : 2;
  const candidates: Array<{ word: string; dist: number; lenDiff: number }> = [];

  for (const dictWord of DICT_SET) {
    if (Math.abs(dictWord.length - lowerWord.length) > maxDist) continue;
    if (maxDist === 2 && dictWord[0] !== lowerWord[0] && dictWord[1] !== lowerWord[1]) continue;
    const dist = damerauLevenshtein(lowerWord, dictWord);
    if (dist <= maxDist) {
      candidates.push({ word: dictWord, dist, lenDiff: Math.abs(dictWord.length - lowerWord.length) });
    }
  }

  candidates.sort(
    (a, b) => a.dist - b.dist || a.lenDiff - b.lenDiff || a.word.localeCompare(b.word),
  );
  return candidates.slice(0, 3).map((c) => c.word);
}

/**
 * Curated synonym suggestions for overused, vague, or repeated words.
 */
export const SYNONYM_MAP: Record<string, string[]> = {
  fix: ['refine', 'correct', 'adjust'],
  good: ['effective', 'strong', 'solid'],
  bad: ['poor', 'flawed', 'weak'],
  nice: ['polished', 'clean', 'pleasant'],
  big: ['large', 'substantial', 'major'],
  small: ['compact', 'minor', 'subtle'],
  very: ['highly', 'extremely', 'remarkably'],
  really: ['truly', 'genuinely', 'notably'],
  thing: ['element', 'aspect', 'detail'],
  things: ['elements', 'aspects', 'details'],
  stuff: ['material', 'details', 'items'],
  get: ['obtain', 'receive', 'acquire'],
  got: ['obtained', 'received', 'became'],
  make: ['create', 'build', 'produce'],
  show: ['display', 'illustrate', 'demonstrate'],
  shows: ['displays', 'illustrates', 'demonstrates'],
  look: ['appear', 'seem', 'resemble'],
  looks: ['appears', 'seems', 'resembles'],
  natural: ['lifelike', 'organic', 'realistic'],
  male: ['masculine', 'men\'s', 'character'],
  important: ['essential', 'critical', 'key'],
  hard: ['challenging', 'demanding', 'complex'],
  easy: ['straightforward', 'simple', 'effortless'],
  fast: ['quick', 'rapid', 'swift'],
  help: ['assist', 'support', 'enable'],
  use: ['utilize', 'apply', 'employ'],
  problem: ['issue', 'challenge', 'concern'],
  happy: ['pleased', 'delighted', 'glad'],
  sad: ['disappointed', 'unfortunate', 'somber'],
};

const ALWAYS_SUGGEST_SYNONYMS = new Set([
  'fix',
  'good',
  'bad',
  'nice',
  'big',
  'small',
  'very',
  'really',
  'thing',
  'things',
  'stuff',
]);

export function suggestSynonyms(lowerWord: string): string[] {
  return SYNONYM_MAP[lowerWord] ?? [];
}

export function isAlwaysSynonymCandidate(lowerWord: string): boolean {
  return ALWAYS_SUGGEST_SYNONYMS.has(lowerWord);
}
