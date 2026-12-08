export const US_STATES = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'],
  ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'],
  ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'],
  ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'],
  ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'],
  ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'],
  ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'],
  ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'],
  ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'],
  ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'],
  ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'],
  ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
]

const MAJOR_CITY_STATE = {
  'new york': 'NY', 'nyc': 'NY', 'brooklyn': 'NY', 'manhattan': 'NY', 'buffalo': 'NY', 'rochester': 'NY', 'syracuse': 'NY', 'albany': 'NY',
  'los angeles': 'CA', 'san francisco': 'CA', 'san diego': 'CA', 'san jose': 'CA', 'sacramento': 'CA', 'oakland': 'CA', 'fresno': 'CA', 'irvine': 'CA', 'palo alto': 'CA', 'santa monica': 'CA', 'pasadena': 'CA', 'sunnyvale': 'CA', 'santa clara': 'CA', 'cupertino': 'CA', 'mountain view': 'CA', 'menlo park': 'CA', 'redwood city': 'CA', 'fremont': 'CA', 'burbank': 'CA',
  'chicago': 'IL', 'naperville': 'IL', 'evanston': 'IL', 'rockford': 'IL', 'schaumburg': 'IL',
  'houston': 'TX', 'dallas': 'TX', 'austin': 'TX', 'san antonio': 'TX', 'fort worth': 'TX', 'plano': 'TX', 'irving': 'TX', 'frisco': 'TX', 'el paso': 'TX', 'pflugerville': 'TX', 'round rock': 'TX', 'katy': 'TX', 'sugar land': 'TX', 'the woodlands': 'TX', 'richardson': 'TX', 'mckinney': 'TX',
  'phoenix': 'AZ', 'scottsdale': 'AZ', 'tempe': 'AZ', 'tucson': 'AZ', 'mesa': 'AZ', 'chandler': 'AZ',
  'philadelphia': 'PA', 'pittsburgh': 'PA', 'allentown': 'PA', 'harrisburg': 'PA',
  'jacksonville': 'FL', 'miami': 'FL', 'tampa': 'FL', 'orlando': 'FL', 'st petersburg': 'FL', 'fort lauderdale': 'FL', 'tallahassee': 'FL', 'boca raton': 'FL',
  'seattle': 'WA', 'bellevue': 'WA', 'redmond': 'WA', 'tacoma': 'WA', 'spokane': 'WA',
  'denver': 'CO', 'boulder': 'CO', 'colorado springs': 'CO', 'aurora': 'CO',
  'boston': 'MA', 'cambridge': 'MA', 'worcester': 'MA', 'waltham': 'MA',
  'atlanta': 'GA', 'alpharetta': 'GA', 'savannah': 'GA', 'marietta': 'GA',
  'charlotte': 'NC', 'raleigh': 'NC', 'durham': 'NC', 'cary': 'NC', 'greensboro': 'NC',
  'detroit': 'MI', 'ann arbor': 'MI', 'grand rapids': 'MI', 'troy': 'MI',
  'minneapolis': 'MN', 'st paul': 'MN', 'saint paul': 'MN', 'bloomington': 'MN',
  'columbus': 'OH', 'cleveland': 'OH', 'cincinnati': 'OH', 'toledo': 'OH', 'dayton': 'OH',
  'indianapolis': 'IN', 'fort wayne': 'IN', 'carmel': 'IN',
  'nashville': 'TN', 'memphis': 'TN', 'knoxville': 'TN', 'franklin': 'TN',
  'portland': 'OR', 'beaverton': 'OR', 'eugene': 'OR',
  'las vegas': 'NV', 'reno': 'NV', 'henderson': 'NV',
  'baltimore': 'MD', 'bethesda': 'MD', 'rockville': 'MD', 'columbia': 'MD',
  'washington': 'DC', 'washington dc': 'DC',
  'richmond': 'VA', 'arlington': 'VA', 'reston': 'VA', 'mclean': 'VA', 'tysons': 'VA', 'alexandria': 'VA', 'norfolk': 'VA',
  'newark': 'NJ', 'jersey city': 'NJ', 'princeton': 'NJ', 'hoboken': 'NJ', 'edison': 'NJ',
  'stamford': 'CT', 'hartford': 'CT', 'new haven': 'CT',
  'salt lake city': 'UT', 'provo': 'UT', 'lehi': 'UT',
  'kansas city': 'MO', 'st louis': 'MO', 'saint louis': 'MO',
  'milwaukee': 'WI', 'madison': 'WI',
  'new orleans': 'LA', 'baton rouge': 'LA',
  'oklahoma city': 'OK', 'tulsa': 'OK',
  'louisville': 'KY', 'lexington': 'KY',
  'omaha': 'NE', 'lincoln': 'NE',
  'albuquerque': 'NM', 'santa fe': 'NM',
  'boise': 'ID', 'birmingham': 'AL', 'huntsville': 'AL', 'des moines': 'IA',
  'charleston': 'SC', 'greenville': 'SC', 'providence': 'RI', 'wilmington': 'DE',
  'honolulu': 'HI', 'anchorage': 'AK', 'fargo': 'ND', 'sioux falls': 'SD',
  'little rock': 'AR', 'jackson': 'MS', 'wichita': 'KS', 'overland park': 'KS',
  'burlington': 'VT', 'manchester': 'NH', 'billings': 'MT', 'cheyenne': 'WY',
}

export function resolveStateInput(raw) {
  const clean = String(raw || '').trim().toLowerCase()
  if (!clean) return { matched: null, candidates: [] }

  // Exact 2-letter code or exact full name match
  const exact = US_STATES.find(
    ([code, name]) => code.toLowerCase() === clean || name.toLowerCase() === clean
  )
  if (exact) {
    return { matched: { code: exact[0], name: exact[1] }, candidates: [{ code: exact[0], name: exact[1] }] }
  }

  // Prefix matching (before user even types the full state name)
  if (clean.length >= 2) {
    const prefixMatches = US_STATES.filter(([, name]) => name.toLowerCase().startsWith(clean))
    if (prefixMatches.length === 1) {
      const [code, name] = prefixMatches[0]
      return { matched: { code, name }, candidates: [{ code, name }] }
    }
    if (prefixMatches.length > 1) {
      return {
        matched: null,
        candidates: prefixMatches.map(([code, name]) => ({ code, name })),
      }
    }
  }

  return { matched: null, candidates: [] }
}

export function resolveCityToState(rawCity) {
  const clean = String(rawCity || '').trim().toLowerCase().replace(/[.,]+$/, '')
  if (!clean) return null

  const exactCode = MAJOR_CITY_STATE[clean]
  if (exactCode) {
    const st = US_STATES.find(([code]) => code === exactCode)
    return st ? { code: st[0], name: st[1] } : null
  }

  // Prefix match on city if >= 3 chars and unique state
  if (clean.length >= 3) {
    const hits = Object.entries(MAJOR_CITY_STATE).filter(([city]) => city.startsWith(clean))
    const uniqueCodes = [...new Set(hits.map(([, code]) => code))]
    if (uniqueCodes.length === 1) {
      const st = US_STATES.find(([code]) => code === uniqueCodes[0])
      return st ? { code: st[0], name: st[1] } : null
    }
  }

  return null
}
