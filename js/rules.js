// Rewrite rules for the built-in engine.
//
// `min` is the lowest strength that applies a rule (1 light, 2 medium, 3 strong).
// `to` is a list of replacements (one is picked), a {casual, natural,
// professional} object of lists, or a function returning a string, '' to cut
// the match, or null to leave it alone. `$1`… insert capture groups.
// START_RULES only look at the opening of a sentence.

const FORM = { '': 0, e: 0, es: 1, s: 1, ed: 2, d: 2, ing: 3 };

/** Picks the right form from one of several verb families: [base, -s, past, -ing]. */
function verb(...families) {
  const fn = ({ groups, pick }) => {
    const index = FORM[(groups[0] ?? '').toLowerCase()];
    if (index === undefined) return null;
    const usable = families.filter((family) => family[index]);
    return usable.length ? pick(usable)[index] : null;
  };
  fn.words = families.flat().filter(Boolean);
  return fn;
}

const byTone = (casual, natural, professional) => ({ casual, natural, professional });

const SHOW = ['show', 'shows', 'showed', 'showing'];
const HIGHLIGHT = ['highlight', 'highlights', 'highlighted', 'highlighting'];

export const START_RULES = [
  {
    id: 'finds-you-well',
    min: 2,
    re: /^i hope (?:this|my) (?:e-?mail|message|note|letter) finds you (?:well|in good health)[.!]*$/i,
    to: [''],
  },
  {
    id: 'lets-dive-in',
    min: 1,
    re: /^let['’]?s (?:dive|delve|dig|jump) (?:right )?(?:in|into it|deeper)[.!]*$/i,
    to: [''],
  },
  {
    id: 'opener-today',
    min: 1,
    re: /^in today['’]s (?:[\w-]+ ){0,3}(?:world|landscape|age|era|society|environment|economy|climate|market|marketplace|times|workplace)(?:,\s*|\s+(?=\w))/i,
    to: byTone(['These days, ', ''], ['Today, ', 'These days, ', ''], ['Today, ', '']),
  },
  {
    id: 'opener-era',
    min: 1,
    re: /^in (?:an? |the |this |our )?(?:(?:increasingly|ever-evolving|ever-changing|rapidly|constantly|fast-paced|modern|digital|interconnected|hyper-connected|connected|globali[sz]ed|changing|evolving|competitive|tech-driven|data-driven|technology-driven|dynamic|complex|busy|post-pandemic|ever-shifting|always-on) )+(?:world|landscape|age|era|society|environment|economy|climate|times),\s*/i,
    to: byTone(['These days, ', ''], ['Today, ', 'These days, ', ''], ['Today, ', '']),
  },
  {
    id: 'opener-day-and-age',
    min: 1,
    re: /^in (?:this|today['’]s) day and age,?\s*/i,
    to: byTone(['These days, '], ['Today, ', 'These days, '], ['Today, ']),
  },
  { id: 'opener-when-it-comes', min: 1, re: /^when it comes to\s+/i, to: ['For ', 'With '] },
  { id: 'opener-end-of-day', min: 1, re: /^at the end of the day,\s*/i, to: ['In the end, ', ''] },
  {
    id: 'opener-filler',
    min: 1,
    re: /^(?:needless to say|as (?:we|you) (?:all )?know|as you (?:may|might) (?:already )?know|it goes without saying(?: that)?|it(?:'s|’s| is) no secret(?: that)?|there(?:'s|’s| is) no denying(?: that)?),?\s+/i,
    to: [''],
  },
  {
    id: 'opener-hedge',
    min: 2,
    re: /^(?:in essence|at its core|essentially|fundamentally|undoubtedly|without a doubt|unquestionably|indeed|interestingly|interestingly enough|notably|importantly|crucially),\s*/i,
    to: [''],
  },
  {
    id: 'opener-additive',
    min: 2,
    re: /^(?:moreover|furthermore|additionally|in addition|what is more),\s*/i,
    to: byTone(['Plus, ', 'Also, ', 'And ', ''], ['Also, ', "What's more, ", 'On top of that, ', ''], ['Also, ', '']),
  },
  {
    id: 'opener-causal',
    min: 2,
    re: /^(?:consequently|therefore|thus|hence|accordingly),?\s+/i,
    to: byTone(['So ', 'So, '], ['So, ', 'As a result, '], ['As a result, ', 'So, ']),
  },
  {
    id: 'opener-contrast',
    min: 2,
    re: /^(?:nevertheless|nonetheless|notwithstanding|that being said|with that being said|having said that),\s*/i,
    to: byTone(['Still, ', 'But '], ['Still, ', 'Even so, '], ['Still, ', 'Even so, ']),
  },
  {
    id: 'opener-however',
    min: 2,
    re: /^however,\s*/i,
    to: byTone(['But ', 'Still, '], ['But ', 'Still, ', 'However, '], ['However, ', 'Still, ']),
  },
  {
    id: 'opener-wrap-up',
    min: 1,
    re: /^(?:in conclusion|in summary|to summari[sz]e|in closing|in sum|to conclude|all things considered),\s*/i,
    to: byTone(['So, ', 'All in all, ', ''], ['All in all, ', 'So, ', 'In short, ', ''], ['In short, ', '']),
  },
  {
    id: 'opener-ultimately',
    min: 2,
    re: /^(?:ultimately|in the grand scheme of things),\s*/i,
    to: byTone(['In the end, ', ''], ['In the end, ', ''], ['', 'In the end, ']),
  },
  { id: 'opener-overall', min: 3, re: /^overall,\s*/i, to: ['', 'All in all, '] },
  { id: 'opener-ordinal', min: 1, re: /^(first|second|third)ly,\s*/i, to: ['$1, '] },
  {
    id: 'opener-leverage',
    min: 1,
    re: /^leverage(?= (?:the|your|our|their|this|these|those|its|existing|every|all|AI|data|tools|technology|it|them)\b)/i,
    to: ['Use', 'Draw on'],
  },
  { id: 'opener-subsequently', min: 1, re: /^subsequently,\s*/i, to: ['Later, ', 'After that, '] },
  { id: 'opener-conversely', min: 2, re: /^conversely,\s*/i, to: ['On the other hand, '] },
  { id: 'opener-going-forward', min: 2, re: /^(?:moving|going) forward,\s*/i, to: ['From now on, ', ''] },
];

export const ANY_RULES = [
  // Throat-clearing that can be cut outright.
  {
    id: 'note-that',
    min: 1,
    re: /\bit(?:'s|’s| is) (?:also |especially |particularly )?(?:important|essential|crucial|vital|worth|key|interesting|helpful|useful|imperative) (?:to (?:note|remember|recogni[sz]e|understand|mention|emphasi[sz]e|highlight|point out|keep in mind|acknowledge|consider|reali[sz]e|stress|bear in mind|be aware)|noting|mentioning|remembering|pointing out|highlighting|emphasi[sz]ing|stressing|recogni[sz]ing)(?: here)?,? that\s+/gi,
    to: [''],
  },
  {
    id: 'should-be-noted',
    min: 1,
    re: /\bit should be (?:noted|mentioned|emphasi[sz]ed|stressed|remembered|pointed out) that\s+/gi,
    to: [''],
  },
  {
    id: 'no-secret',
    min: 1,
    re: /\bit (?:goes without saying|is no secret|is undeniable|cannot be denied|can['’]t be denied) that\s+/gi,
    to: [''],
  },
  { id: 'day-and-age', min: 1, re: /\bin (?:today['’]s|this) day and age\b/gi, to: ['today', 'these days'] },

  // Long ways of saying short things.
  { id: 'in-order-to', min: 1, re: /\bin order to\b/gi, to: ['to'] },
  { id: 'in-order-for', min: 1, re: /\bin order for\b/gi, to: ['for'] },
  { id: 'due-to-fact', min: 1, re: /\b(?:due to|owing to|because of|on account of) the fact that\b/gi, to: ['because'] },
  { id: 'light-of-fact', min: 1, re: /\bin light of the fact that\b/gi, to: ['since', 'because'] },
  { id: 'despite-fact', min: 1, re: /\b(?:despite|in spite of) the fact that\b/gi, to: ['even though', 'although'] },
  { id: 'given-fact', min: 1, re: /\bgiven the fact that\b/gi, to: ['since', 'given that'] },
  { id: 'event-that', min: 1, re: /\bin the event that\b/gi, to: ['if'] },
  { id: 'this-point-in-time', min: 1, re: /\bat this (?:point|moment) in time\b/gi, to: ['now', 'right now'] },
  { id: 'that-point-in-time', min: 1, re: /\bat that (?:point|moment) in time\b/gi, to: ['then', 'at that point'] },
  { id: 'present-time', min: 1, re: /\bat the present time\b/gi, to: ['now', 'currently'] },
  { id: 'purpose-of', min: 1, re: /\bfor the purpose of\b/gi, to: ['for'] },
  { id: 'with-regard', min: 1, re: /\b(?:with|in) regards? to\b/gi, to: ['about', 'on'] },
  { id: 'proximity', min: 1, re: /\bin close proximity to\b/gi, to: ['near', 'close to'] },
  {
    id: 'majority-of-det',
    min: 1,
    re: /\bthe (?:vast |overwhelming |great )?majority of (the|their|our|your|these|those|its|his|her|my|them|us|this|that)\b/gi,
    to: ['most of $1'],
  },
  { id: 'majority-of', min: 1, re: /\bthe (?:vast |overwhelming |great )?majority of\b/gi, to: ['most'] },
  {
    id: 'number-of',
    min: 1,
    re: /\ba (?:large|great|huge|vast|significant|substantial|considerable) number of\b/gi,
    to: byTone(['lots of', 'a lot of'], ['many', 'a lot of'], ['many']),
  },
  {
    id: 'amount-of',
    min: 1,
    re: /\ba (?:large|great|huge|vast|significant|substantial|considerable) amount of\b/gi,
    to: byTone(['a lot of', 'lots of'], ['a lot of', 'plenty of'], ['a great deal of']),
  },
  {
    id: 'portion-of',
    min: 1,
    re: /\ba (?:large|significant|substantial|considerable) (?:portion|proportion|percentage|share) of\b/gi,
    to: byTone(['a big chunk of', 'much of'], ['a big part of', 'much of'], ['a large share of', 'much of']),
  },
  {
    id: 'range-of',
    min: 1,
    re: /\ba (?:wide|broad|vast|diverse) (?:range|array|variety|spectrum|selection|assortment) of\b/gi,
    to: byTone(['all kinds of', 'lots of'], ['all kinds of', 'many', 'a range of'], ['a range of', 'many']),
  },
  {
    id: 'plethora-of',
    min: 1,
    re: /\b(an?|the) (?:myriad|plethora|multitude|abundance|cornucopia|smorgasbord) of\b/gi,
    to: ({ groups, pick, tone }) =>
      groups[0].toLowerCase() === 'the'
        ? 'the many'
        : pick(
            {
              casual: ['lots of', 'plenty of', 'tons of'],
              natural: ['plenty of', 'lots of', 'countless'],
              professional: ['many', 'countless'],
            }[tone],
          ),
    words: ['lots', 'plenty', 'tons', 'countless', 'many'],
  },
  { id: 'myriad', min: 1, re: /\bmyriad\b/gi, to: ['countless', 'many'] },
  { id: 'numerous', min: 2, re: /\bnumerous\b/gi, to: ['many'] },
  { id: 'individuals', min: 1, re: /\bindividuals\b/gi, to: ['people'] },
  {
    id: 'able-to',
    min: 1,
    re: /\b(is|are|was|were) able to\b/gi,
    to: ({ groups, pick }) => (/^(?:is|are)$/i.test(groups[0]) ? 'can' : pick(['could', 'managed to'])),
    words: ['can', 'could', 'managed'],
  },
  {
    id: 'has-ability',
    min: 1,
    re: /\b(has|have|had) the (?:ability|capacity|capability) to\b/gi,
    to: ({ groups }) => (/^had$/i.test(groups[0]) ? 'could' : 'can'),
    words: ['can', 'could'],
  },
  {
    id: 'make-use-of',
    min: 1,
    re: /\b(make|makes|made|making) use of\b/gi,
    to: ({ groups }) => ({ make: 'use', makes: 'uses', made: 'used', making: 'using' })[groups[0].toLowerCase()],
    words: ['use', 'uses', 'used', 'using'],
  },
  { id: 'utilize', min: 1, re: /\butili[sz](e|es|ed|ing)\b/gi, to: verb(['use', 'uses', 'used', 'using']) },
  { id: 'utilization', min: 1, re: /\butili[sz]ation\b/gi, to: ['use'] },
  { id: 'prior-to', min: 1, re: /\bprior to\b/gi, to: ['before'] },
  { id: 'subsequent-to', min: 1, re: /\bsubsequent to\b/gi, to: ['after'] },
  { id: 'subsequently', min: 1, re: /\bsubsequently\b/gi, to: ['later', 'then'] },
  {
    id: 'commence',
    min: 1,
    re: /\bcommenc(e|es|ed|ing)\b/gi,
    to: verb(['start', 'starts', 'started', 'starting'], ['begin', 'begins', 'began', 'beginning']),
  },
  {
    id: 'ascertain',
    min: 1,
    re: /\bascertain(|s|ed|ing)\b/gi,
    to: verb(['find out', 'finds out', 'found out', 'finding out'], ['work out', 'works out', 'worked out', 'working out']),
  },
  { id: 'endeavor-to', min: 1, re: /\bendeavou?r(|s|ed|ing) to\b/gi, to: verb(['try to', 'tries to', 'tried to', 'trying to']) },
  { id: 'endeavors', min: 1, re: /\bendeavou?rs\b/gi, to: ['efforts'] },
  { id: 'endeavor', min: 1, re: /\bendeavou?r\b/gi, to: ['effort', 'project'] },
  { id: 'facilitate', min: 2, re: /\bfacilitat(e|es|ing)\b/gi, to: verb(['help with', 'helps with', null, 'helping with']) },
  { id: 'emerged-as', min: 1, re: /\b(has|have|had) emerged as\b/gi, to: ['$1 become'] },
  { id: 'emerge-as', min: 1, re: /\bemerg(e|es|ed|ing) as\b/gi, to: verb(['become', 'becomes', 'became', 'becoming']) },
  { id: 'merely', min: 1, re: /\bmerely\b/gi, to: ['just'] },
  { id: 'imperative', min: 1, re: /\b(is|it['’]s|be|remains) imperative\b/gi, to: ['$1 important', '$1 essential'] },

  // Stock phrases built around buzzwords.
  {
    id: 'testament',
    min: 1,
    re: /(\b(?:is|was|are|were|stands as|stood as|serves as|served as|remains|remained|stand as|serve as|remain)|['’]s)\s+(?:a |an )?(?:true |real |clear |powerful |strong |living |lasting |fitting |shining |great )?testaments? to\b/gi,
    to: ({ groups, pick }) => {
      const v = groups[0].toLowerCase();
      if (v === "'s" || v === '’s') return ' ' + pick(['shows', 'says a lot about']);
      if (/^(?:is|stands as|serves as|remains)$/.test(v)) return pick(['shows', 'says a lot about']);
      if (/^(?:was|stood as|served as|remained)$/.test(v)) return pick(['showed', 'said a lot about']);
      return v === 'were' ? 'showed' : pick(['show', 'say a lot about']);
    },
    words: ['shows', 'says', 'showed', 'said', 'show', 'say'],
  },
  {
    id: 'testament-np',
    min: 1,
    re: /\ban? (?:true |real |clear |powerful |strong |living |lasting |fitting )?testament to\b/gi,
    to: ['proof of'],
  },
  {
    id: 'tapestry-of',
    min: 1,
    re: /\b(a|an|the)\s+(?:rich |vibrant |intricate |complex |diverse |colou?rful |beautiful |vast )?tapestry of\b/gi,
    to: ({ groups, pick }) => (groups[0].toLowerCase() === 'the' ? 'the ' : 'a ') + pick(['mix', 'blend']) + ' of',
    words: ['mix', 'blend'],
  },
  {
    id: 'tapestry',
    min: 1,
    re: /\b(?:rich |vibrant |intricate )?tapestr(y|ies)\b/gi,
    to: ({ groups, pick }) => pick(['mix', 'blend']) + (groups[0].toLowerCase() === 'ies' ? 'es' : ''),
    words: ['mix', 'blend'],
  },
  { id: 'realm-of', min: 1, re: /\b(in|within|into) the (?:realm|sphere|domain) of\b/gi, to: ['$1'] },
  { id: 'realm', min: 1, re: /\brealm(s?)\b/gi, to: ['world$1'] },
  {
    id: 'landscape',
    min: 1,
    guard: false,
    re: /\b(digital|ever-evolving|ever-changing|evolving|changing|modern|tech|technology|technological|online|AI|business|marketing|media|corporate|startup|software|content|retail|financial|educational|healthcare|cybersecurity|security|social media|global)\s+landscape\b/gi,
    to: ({ match, groups }) => (/Landscape$/.test(match) ? null : groups[0] + ' world'),
    words: [],
  },
  {
    id: 'ever-evolving',
    min: 1,
    re: /\bever-(evolving|changing|shifting|growing|expanding|increasing)\b/gi,
    to: ({ groups, pick }) =>
      /^(?:evolving|changing|shifting)$/i.test(groups[0]) ? pick(['fast-changing', 'changing']) : 'growing',
    words: ['fast-changing', 'changing', 'growing'],
  },
  {
    id: 'rapidly-evolving',
    min: 1,
    re: /\b(?:rapidly|constantly|continuously|continually) (?:evolving|changing|shifting)\b/gi,
    to: ['fast-changing', 'always changing'],
  },
  {
    id: 'role-in',
    min: 1,
    re: /\b(plays|play) an? (?:crucial|vital|pivotal|key|significant|critical|major|important|central|essential|fundamental|instrumental|integral|decisive|prominent) role in\b/gi,
    to: ({ groups, before, pick }) => {
      if (groups[0].toLowerCase() === 'plays') return pick(['is key to', 'is central to']);
      if (/\b(?:can|could|will|would|may|might|should|must|to)\s+$/i.test(before)) return pick(['be key to', 'be central to']);
      if (/\b(?:they|we|you)\s+$/i.test(before)) return pick(['are key to', 'are central to']);
      return null;
    },
    words: ['is', 'be', 'are'],
  },
  {
    id: 'navigate-complexities',
    min: 1,
    re: /\bnavigat(e|es|ed|ing) (?:the |these |those |its |their |our |your )?(?:many )?(?:complexities|intricacies|nuances|ins and outs) of\b/gi,
    to: verb(['handle', 'handles', 'handled', 'handling'], ['deal with', 'deals with', 'dealt with', 'dealing with']),
  },
  {
    id: 'navigate-challenges',
    min: 1,
    re: /\bnavigat(e|es|ed|ing)(?= (?:(?:the|these|those|its|their|our|your|his|her|my|any|many|all|several|some|multiple|various|numerous|such|new|key|common|potential|daily|everyday|unexpected) ){0,2}(?:challenges|complexities|intricacies|uncertainties|ups and downs|obstacles|hurdles|pitfalls|difficulties|nuances)\b)/gi,
    to: verb(
      ['handle', 'handles', 'handled', 'handling'],
      ['deal with', 'deals with', 'dealt with', 'dealing with'],
      ['get through', 'gets through', 'got through', 'getting through'],
    ),
  },
  { id: 'delve', min: 1, re: /\bdelv(e|es|ed|ing)\b/gi, to: verb(['dig', 'digs', 'dug', 'digging'], ['look', 'looks', 'looked', 'looking']) },
  { id: 'deep-dive-into', min: 1, re: /\bdeep[- ]dive into\b/gi, to: ['close look at'] },
  { id: 'deep-dive', min: 1, re: /\bdeep[- ]dives?\b/gi, to: ['close look'] },
  {
    id: 'dive-deeper',
    min: 1,
    re: /\b(dive|dives|dived|dove|diving) deeper into\b/gi,
    to: ({ groups }) =>
      ({ dive: 'dig', dives: 'digs', dived: 'dug', dove: 'dug', diving: 'digging' })[groups[0].toLowerCase()] + ' deeper into',
    words: ['dig', 'digs', 'dug', 'digging'],
  },
  {
    id: 'dive-into',
    min: 1,
    re: /\b(dive|dives|dived|dove|diving) (?:deep |right )?into\b/gi,
    to: ({ groups, pick }) => {
      const i = { dive: 0, dives: 1, dived: 2, dove: 2, diving: 3 }[groups[0].toLowerCase()];
      return pick([
        ['look at', 'looks at', 'looked at', 'looking at'],
        ['get into', 'gets into', 'got into', 'getting into'],
      ])[i];
    },
    words: ['look', 'looks', 'looked', 'looking', 'get', 'gets', 'got', 'getting'],
  },
  {
    id: 'leverage-forms',
    min: 1,
    re: /\bleverag(es|ed|ing)\b(?! (?:buyouts?|loans?|ETFs?|funds?|positions?|trading|finance|ratios?))/gi,
    to: verb([null, 'uses', 'used', 'using'], [null, 'draws on', 'drew on', 'drawing on']),
  },
  {
    id: 'leverage',
    min: 1,
    re: /(?<=\b(?:to|can|could|will|would|should|must|may|might|we|you|they|I|and|or|that|who|which|also|better|fully|effectively|help|helps|let|lets|then|easily|now|simply|successfully|quickly|further|really)\s)leverage\b/gi,
    to: ['use', 'draw on'],
  },
  {
    id: 'harness-power',
    min: 1,
    re: /\bharness(|es|ed|ing) (?:the )?(?:full |true )?(?:power|potential|capabilities|strengths?) of\b/gi,
    to: verb(['use', 'uses', 'used', 'using'], ['tap into', 'taps into', 'tapped into', 'tapping into']),
  },
  {
    id: 'unleash-power',
    min: 1,
    re: /\bunleash(|es|ed|ing) (?:the )?(?:full |true )?(?:power|potential) of\b/gi,
    to: verb(['make full use of', 'makes full use of', 'made full use of', 'making full use of']),
  },
  {
    id: 'harness',
    min: 1,
    re: /\bharness(|es|ed|ing)\b(?= (?:AI|data|technology|technologies|tools|the|their|our|your|its|this|these|new|modern|machine|renewable|solar|wind|energy)\b)/gi,
    to: verb(['use', 'uses', 'used', 'using'], ['tap', 'taps', 'tapped', 'tapping']),
  },
  {
    id: 'unlock-potential-of',
    min: 1,
    re: /\bunlock(|s|ed|ing) the (?:full |true )?potential of\b/gi,
    to: verb(
      ['make the most of', 'makes the most of', 'made the most of', 'making the most of'],
      ['get the most out of', 'gets the most out of', 'got the most out of', 'getting the most out of'],
    ),
  },
  {
    id: 'unlock-your-potential',
    min: 1,
    re: /\bunlock(|s|ed|ing) (your|their|our|its|his|her|my) (?:full |true )?potential\b/gi,
    to: ({ groups }) =>
      ({ '': 'reach', s: 'reaches', ed: 'reached', ing: 'reaching' })[groups[0].toLowerCase()] + ' ' + groups[1] + ' full potential',
    words: ['reach', 'reaches', 'reached', 'reaching'],
  },
  {
    id: 'unlock-new',
    min: 1,
    re: /\bunlock(|s|ed|ing)(?= (?:new |more |fresh |greater |real |hidden |untapped )?(?:opportunities|possibilities|insights|value|growth|doors|benefits|creativity|savings|efficiencies|potential|markets|revenue)\b)/gi,
    to: verb(['open up', 'opens up', 'opened up', 'opening up']),
  },
  {
    id: 'unleash',
    min: 1,
    re: /\bunleash(|es|ed|ing)\b/gi,
    to: verb(['bring out', 'brings out', 'brought out', 'bringing out'], ['release', 'releases', 'released', 'releasing']),
  },
  {
    id: 'embark-journey',
    min: 1,
    re: /\bembark(|s|ed|ing) (?:up)?on (?:a|an|this|your|our|their|the) (?:[\w-]+ )?(?:journey|quest|mission|adventure) to\b/gi,
    to: verb(['set out to', 'sets out to', 'set out to', 'setting out to']),
  },
  {
    id: 'embark',
    min: 1,
    re: /\bembark(|s|ed|ing) (?:up)?on\b/gi,
    to: verb(['start', 'starts', 'started', 'starting'], ['begin', 'begins', 'began', 'beginning']),
  },
  {
    id: 'foster',
    min: 1,
    re: /\bfoster(|s|ed|ing)\b(?! (?:care|carers?|parents?|child(?:ren)?|homes?|famil(?:y|ies)|mothers?|fathers?|kids?|dogs?|cats?|pets?|animals?|placements?|system|agency|agencies)\b)/gi,
    to: verb(['build', 'builds', 'built', 'building'], ['encourage', 'encourages', 'encouraged', 'encouraging']),
  },
  {
    id: 'bolster',
    min: 1,
    re: /\bbolster(|s|ed|ing)\b/gi,
    to: verb(['strengthen', 'strengthens', 'strengthened', 'strengthening'], ['boost', 'boosts', 'boosted', 'boosting']),
  },
  {
    id: 'underscore',
    min: 1,
    re: /\bunderscor(e|es|ed|ing)\b(?= (?:the|that|how|why|its|their|our|this|these|a|an|what|just|both|his|her|your|my|importance|need|value|role)\b)/gi,
    to: verb(SHOW, HIGHLIGHT),
  },
  {
    id: 'showcase',
    min: 1,
    re: /(?<!\b(?:a|the|our|their|its|annual|your|this) )\bshowcas(e|es|ed|ing)\b/gi,
    to: verb(SHOW, HIGHLIGHT),
  },
  { id: 'elevate', min: 1, re: /\belevat(e|es|ing)\b/gi, to: verb(['lift', 'lifts', null, 'lifting'], ['improve', 'improves', null, 'improving']) },
  { id: 'enhance', min: 2, re: /\benhanc(e|es|ed|ing)\b/gi, to: verb(['improve', 'improves', 'improved', 'improving']) },
  { id: 'enhancement', min: 2, re: /\benhancement(s?)\b/gi, to: ['improvement$1'] },
  { id: 'streamline', min: 2, re: /\bstreamlin(e|es|ed|ing)\b/gi, to: verb(['simplify', 'simplifies', 'simplified', 'simplifying']) },
  {
    id: 'empower',
    min: 2,
    re: /\bempower(|s)\b(?= (?:you|users|people|teams|businesses|them|us|individuals|employees|students|customers|organi[sz]ations|everyone|anyone|creators|developers|small|staff|workers|readers|learners|members|communities)\b)/gi,
    to: verb(['help', 'helps', null, null], ['enable', 'enables', null, null]),
  },
  {
    id: 'boast',
    min: 1,
    re: /\bboast(|s|ed|ing)\b(?= (?:a|an|the|over|more|some|its|their|nearly|almost|around|about|\d))/gi,
    to: verb(['have', 'has', 'had', 'having']),
  },
  {
    id: 'revolutionize',
    min: 1,
    re: /\brevolutioni[sz](e|es|ed|ing)\b/gi,
    to: verb(['change', 'changes', 'changed', 'changing'], ['reshape', 'reshapes', 'reshaped', 'reshaping']),
  },
  {
    id: 'game-changer',
    min: 1,
    re: /\bgame[- ]chang(er|ers|ing)\b/gi,
    to: ({ groups, pick, tone }) => {
      const form = groups[0].toLowerCase();
      if (form === 'ing') return 'major';
      const choices = { casual: ['big deal'], natural: ['major force', 'big deal'], professional: ['major force'] }[tone];
      const one = pick(choices);
      return form === 'ers' ? `${one}s` : one;
    },
    words: ['big', 'major'],
  },
  {
    id: 'increasingly-world',
    min: 1,
    re: /\bin an? (?:increasingly|ever more|ever-more) (interconnected|connected|digital|globali[sz]ed|complex|competitive|uncertain|crowded|busy|online) world\b/gi,
    to: ['in a more $1 world'],
  },
  {
    id: 'dont-hesitate',
    min: 1,
    re: /\b(?:please )?(?:do not|don['’]t) hesitate to (?:reach out|get in touch)(?: (?:to|with) me)?(?= if\b)/gi,
    to: byTone(['Just let me know'], ['Let me know'], ['Please let me know']),
    words: [],
  },
  { id: 'paradigm-shift', min: 1, re: /\bparadigm shift(s?)\b/gi, to: ['big shift$1', 'major change$1'] },
  { id: 'transformative', min: 1, re: /\btransformative\b/gi, to: ['major', 'far-reaching'] },
  { id: 'groundbreaking', min: 1, re: /\bground-?breaking\b/gi, to: ['pioneering', 'major'] },
  // `group` makes rules with the same choices take turns, so two of them in a row don't both become "modern".
  { id: 'cutting-edge', group: 'modern', min: 1, re: /\bcutting-edge\b/gi, to: ['modern', 'advanced'] },
  { id: 'state-of-the-art', group: 'modern', min: 1, re: /\bstate-of-the-art\b/gi, to: ['modern', 'advanced'] },
  {
    id: 'seamlessly',
    min: 1,
    re: /\bseamlessly\b/gi,
    to: ({ before, after }) =>
      /\b(?:works?|run|runs|integrates?|fits?|blends?|flows?|transitions?|connects?|syncs?|switch(?:es)?|moves?|merges?|operates?|functions?)\s+$/i.test(before) ||
      /^\s+(?:integrat|blend|connect|work|fit|flow|transition|switch|sync|merg|mov|run|operat|function|combin|mix|pair)/i.test(after)
        ? 'smoothly'
        : 'easily',
    words: ['easily', 'smoothly'],
  },
  { id: 'seamless', min: 1, re: /\bseamless\b/gi, to: ['smooth', 'easy'] },
  {
    id: 'robust',
    min: 1,
    re: /\brobust\b(?! (?:standard|estimat|regression|statistic|optimi[sz]ation|control|covariance))/gi,
    to: ['solid', 'strong', 'sturdy'],
  },
  { id: 'comprehensive', min: 2, re: /\bcomprehensive\b/gi, to: ['complete', 'thorough', 'full'] },
  { id: 'pivotal', min: 1, re: /\bpivotal\b/gi, to: ['key', 'major'] },
  {
    id: 'crucial',
    min: 1,
    re: /\bcrucial\b/gi,
    to: ({ after, pick }) => (/^\s+(?:to|that|for)\b/i.test(after) ? 'important' : pick(['important', 'key'])),
    words: ['important', 'key'],
  },
  { id: 'vital', min: 2, re: /\bvital\b(?! (?:signs?|statistics|records|organs?)\b)/gi, to: ['important', 'essential'] },
  {
    id: 'paramount',
    min: 1,
    re: /\b(is|are|was|were|remains|remain) paramount\b/gi,
    to: ({ groups }) =>
      ({
        is: 'matters most',
        remains: 'matters most',
        are: 'matter most',
        remain: 'matter most',
        was: 'mattered most',
        were: 'mattered most',
      })[groups[0].toLowerCase()],
    words: ['matters', 'matter', 'mattered'],
  },
  { id: 'paramount-importance', min: 1, re: /\bof (?:the )?(?:utmost|paramount) importance\b/gi, to: ['very important', 'essential'] },
  { id: 'meticulous', min: 1, re: /\bmeticulous(ly)?\b/gi, to: ['careful$1'] },
  { id: 'intricacies', min: 1, re: /\bintricacies\b/gi, to: ['details', 'ins and outs'] },
  { id: 'intricate', min: 1, re: /\bintricate\b/gi, to: ['detailed', 'complex'] },
  { id: 'multifaceted', min: 1, re: /\bmulti-?faceted\b/gi, to: ['complex', 'varied'] },
  { id: 'holistically', min: 1, re: /\bholistically\b/gi, to: ['as a whole'] },
  { id: 'holistic', min: 1, re: /\bholistic\b/gi, to: ['well-rounded', 'all-round'] },
  { id: 'nuanced', min: 2, re: /\bnuanced\b/gi, to: ['subtle', 'careful'] },
  {
    id: 'vibrant',
    min: 1,
    re: /\bvibrant\b/gi,
    to: ({ after }) =>
      /^\s+(?:colou?rs?|hues?|shades?|palettes?|paint|reds?|blues?|greens?|yellows?|oranges?|purples?|pinks?|tones?)\b/i.test(after)
        ? 'bright'
        : 'lively',
    words: ['bright', 'lively'],
  },
  { id: 'bustling', min: 1, re: /\bbustling\b/gi, to: ['busy', 'lively'] },
  { id: 'innovative', min: 2, re: /\binnovative\b/gi, to: ['new', 'fresh', 'clever'] },
  { id: 'noteworthy', min: 1, re: /\bnoteworthy\b/gi, to: ['notable'] },
  { id: 'commendable', min: 1, re: /\bcommendable\b/gi, to: ['impressive', 'admirable'] },
  { id: 'invaluable', min: 2, re: /\binvaluable\b/gi, to: ['very useful', 'priceless'] },

  // Set formulas.
  { id: 'not-only', min: 2, re: /(?<=\b[a-z]+ )not (?:only|just) (.{2,120}?),? but also\b/gi, to: ['$1 and'] },

  // Intensifiers that inflate rather than inform.
  {
    id: 'truly',
    min: 2,
    re: /(?<!\byours )\b(?:truly|undeniably|unquestionably|indisputably|profoundly)\s+/gi,
    to: ({ after }) => (/^\p{Ll}/u.test(after) ? '' : null),
    words: [],
  },
  {
    id: 'incredibly',
    min: 2,
    re: /\b(?:incredibly|remarkably|exceptionally|immensely|tremendously|extraordinarily)\s+/gi,
    to: ({ after, pick, tone }) =>
      /^\p{Ll}/u.test(after) ? pick(tone === 'professional' ? ['very ', ''] : ['really ', 'very ']) : null,
    words: ['really', 'very'],
  },
  {
    id: 'absolutely',
    min: 2,
    re: /\babsolutely\s+(?=(?:essential|necessary|crucial|vital|critical|key|fundamental|perfect|stunning|amazing|incredible|indispensable)\b)/gi,
    to: [''],
  },
  {
    id: 'indeed',
    min: 2,
    re: /(?<=\b(?:is|are|was|were|has|have|had|does|do|did|will|can|could|would|should)) indeed\b/gi,
    to: [''],
  },
];

/** Every word a rule can put in front of a noun, so "a"/"an" can be fixed after a swap. */
export function replacementWords() {
  const out = new Set();
  const add = (s) => {
    const w = /^\s*([A-Za-z][\w-]*)/.exec(String(s ?? ''));
    if (w) out.add(w[1].toLowerCase());
  };
  const visit = (to) => {
    if (typeof to === 'function') (to.words ?? []).forEach(add);
    else if (Array.isArray(to)) to.forEach(add);
    else if (to && typeof to === 'object') Object.values(to).forEach(visit);
  };
  for (const rule of [...START_RULES, ...ANY_RULES]) {
    visit(rule.to);
    (rule.words ?? []).forEach(add);
  }
  ['world', 'always', 'important', 'essential', 'very', 'really'].forEach(add);
  return out;
}
