"""
extractor/patterns.py — Semantic Validation & Extraction Regex Engine

Translates and enhances validated extraction algorithms from the TalentScout core.
Includes strict location validation, title/company separation, degree markers,
and school detection.
"""

import re
import unicodedata
from typing import Optional, Tuple, List, Dict, Any, Set

# Rejection keywords for locations (prevents "Power Engineering" distractor bug and educational institute overlap)
LOCATION_REJECT_TERMS = re.compile(
    r"\b(?:engineer|engineering|developer|recruiter|recruiting|talent|manager|"
    r"consultant|analyst|specialist|officer|director|lead|head|vp|president|"
    r"designer|scientist|marketing|sales|architect|intern|assistant|advisor|"
    r"technician|contract|full-time|part-time|corp|corporation|inc|"
    r"llc|ltd|gmbh|technologies|technology|tech|solutions|services|group|holdings|"
    r"university|college|institute|school|academy|polytechnic|alumni|student|"
    r"bachelor|master|doctor|phd|degree)\b",
    re.IGNORECASE,
)

# Comprehensive geographic indicators (US States, Countries, Major Global Tech Metro Hubs)
GEO_INDICATORS = re.compile(
    r"\b(?:area|greater|city|county|region|metro|metropolitan|district|remote|"
    r"united states|united kingdom|usa|uk|canada|india|australia|germany|france|"
    r"netherlands|singapore|brazil|spain|italy|ireland|switzerland|sweden|japan|"
    r"uae|dubai|mexico|poland|philippines|alabama|alaska|arizona|arkansas|california|"
    r"colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|"
    r"iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|"
    r"mississippi|missouri|montana|nebraska|nv|new hampshire|new jersey|new mexico|"
    r"new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|"
    r"south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|"
    r"west virginia|wisconsin|wyoming|england|scotland|wales|london|boston|chicago|seattle|"
    r"austin|san francisco|sf bay|los angeles|atlanta|dallas|houston|denver|phoenix|"
    r"philadelphia|san diego|miami|portland|toronto|vancouver|berlin|paris|amsterdam|"
    r"tokyo|sydney|melbourne|bangalore|bengaluru|mumbai|hyderabad|pune|chennai|delhi|"
    r"noida|gurgaon|raleigh|durham|chapel hill|san jose|salt lake city|dallas-fort worth|"
    r"ontario|british columbia|quebec|alberta|montreal|montréal|calgary|ottawa|"
    r"karnataka|tamil nadu|gujarat|kolkata|ahmedabad|kerala|munich|frankfurt|barcelona|"
    r"lisbon|milan|dublin|zurich|zürich|stockholm|oslo|copenhagen|vienna|brussels|warsaw|"
    r"manchester|birmingham|leeds|edinburgh|bristol|são paulo|sao paulo|buenos aires|bogotá|bogota|"
    r"las vegas|fort worth|milwaukee|indianapolis|columbus|charlotte|baltimore|tampa|orlando|"
    r"pittsburgh|cincinnati|cleveland|sacramento|kansas city|san antonio|el paso|nashville|"
    r"memphis|oklahoma city|louisville|albuquerque|tucson|fresno|mesa|omaha|germantown|madison|"
    r"south africa|eastern cape|western cape|northern cape|kwazulu-natal|gauteng|limpopo|mpumalanga|"
    r"free state|north west|port elizabeth|cape town|johannesburg|durban|pretoria|east london|"
    r"bloemfontein|pietermaritzburg|polokwane|nelspruit|kimberley|bisho|mahikeng|mbombela|"
    r"nigeria|lagos|abuja|kenya|nairobi|ghana|accra|ethiopia|addis ababa|egypt|cairo|"
    r"tanzania|dar es salaam|uganda|kampala|senegal|dakar|cameroon|douala|ivory coast|abidjan|"
    r"morocco|casablanca|rabat|algeria|tunis|tunisia|angola|luanda|zambia|lusaka|"
    r"zimbabwe|harare|botswana|gaborone|namibia|windhoek|mozambique|maputo|rwanda|kigali|"
    r"new zealand|auckland|wellington|christchurch|oslo|helsinki|riga|tallinn|vilnius|"
    r"budapest|prague|bratislava|zagreb|belgrade|sofia|bucharest|athens|istanbul|ankara|"
    r"beirut|amman|riyadh|jeddah|doha|kuwait|muscat|abu dhabi|karachi|lahore|"
    r"islamabad|dhaka|colombo|kathmandu|yangon|bangkok|hanoi|jakarta|manila|"
    r"kuala lumpur|hong kong|taipei|seoul|osaka|beijing|shanghai|shenzhen|guangzhou)\b",
    re.IGNORECASE,
)

# Comprehensive Non-Human Noise Word Blacklist for Candidate Name Screening
NON_PERSON_NAME_KEYWORDS = frozenset({
    # Degrees & Education
    'degree', 'degrees', 'bachelor', 'bachelors', 'bactklors', 'bactkloes', 'master', 'masters',
    'doctorate', 'diploma', 'certificate', 'certification', 'alumni', 'graduate', 'undergraduate',
    'university', 'college', 'school', 'academy', 'institute', 'education', 'campus', 'science',
    'computer', 'engineering', 'informatics', 'kinesiology', 'humanities',
    # Licenses, Certifications & Requirements
    'license', 'licenses', 'driver', 'drivers', 'driving', 'cdl', 'clearance', 'authorized',
    'authorization', 'screening', 'screen', 'test', 'testing', 'check', 'background',
    # Occupation & Role Nouns as Names
    'professional', 'professionals', 'contractor', 'contractors', 'handyman', 'detailer',
    'cleaner', 'cleaning', 'technician', 'mechanic', 'operator', 'installer', 'installation',
    'worker', 'workers', 'laborer', 'laborers', 'helper', 'helpers', 'crew', 'staff',
    'assistant', 'specialist', 'coordinator', 'consultant', 'analyst', 'recruiter',
    'sourcer', 'manager', 'director', 'engineer', 'developer',
    # Benefits, Leave & Compensation
    'medical', 'dental', 'vision', 'retirement', 'retrernent', 'retire', 'pension',
    'insurance', 'benefits', 'benefit', '401k', 'fsa', 'hsa', 'pto', 'vacation',
    'leave', 'stipend', 'reimbursement', 'disability', 'perks', 'compensation',
    'allowance', 'commuter', 'parental', 'wellness', 'relocation', 'bonus', 'equity',
    # Application & Hiring UI
    'application', 'applications', 'apply', 'applying', 'applicant', 'applicants',
    'online', 'interview', 'interviews', 'rejoin', 'questionnaire', 'assessment',
    'submission', 'submitting', 'resume', 'resumes', 'portal', 'posting', 'postings',
    'requisition', 'listing', 'listings', 'vacancy', 'vacancies', 'opening', 'openings',
    'search', 'utility', 'deployment', 'homage', 'festival', 'center', 'claim',
    'job', 'jobs', 'career', 'careers', 'hire', 'hiring', 'work', 'works',
    'my', 'our', 'all', 'the', 'your', 'verified', 'premium', 'badge',
    # Work Authorization & Visas
    'visa', 'visas', 'citizenship', 'citizen', 'citizens', 'sponsorship', 'sponsor',
    'sponsors', 'greencard', 'w2', 'c2c', '1099', 'tax', 'hourly', 'salary',
    'full-time', 'part-time', 'contract', 'in-person', 'travel', 'remote', 'hybrid', 'on-site',
    # Cities & States
    'vegas', 'vegos', 'fort', 'worth', 'angeles', 'francisco', 'diego', 'jose',
    'antonio', 'orleans', 'charlotte', 'columbus', 'indianapolis', 'denver',
    'seattle', 'boston', 'atlanta', 'miami', 'austin', 'houston', 'dallas',
    'phoenix', 'philadelphia', 'detroit', 'memphis', 'baltimore', 'milwaukee',
    'albuquerque', 'tucson', 'fresno', 'sacramento', 'mesa', 'omaha', 'raleigh',
    'oakland', 'minneapolis', 'tulsa', 'wichita', 'arlington', 'bakersfield',
    'aurora', 'tampa', 'tamva', 'honolulu', 'anaheim', 'chicago', 'germantown',
    'madison', 'orlando', 'cleveland', 'pittsburgh', 'cincinnati', 'greensboro',
    'plano', 'newark', 'irvine', 'toledo', 'durham', 'laredo', 'scottsdale',
    'glendale', 'gilbert', 'winston-salem', 'lubbock', 'reno', 'chandler',
    'chesapeake', 'fremont', 'baton', 'rouge', 'richmond', 'boise', 'birmingham',
    'spokane', 'rochester', 'auburn', 'hills', 'falls', 'church', 'saint',
    'louis', 'alamos', 'chester', 'preschool', 'stores', 'rock', 'state',
    # Tech & Software Products
    'cisco', 'catalyst', 'guidewire', 'sap', 'oracle', 'salesforce', 'investment',
    # OCR Glitches & Sourcing Platform Noise
    'cz', 'fo', 'mard', 'relewnce', 'termlogy', 'cotamt', 'fim', 'lre', 'cause',
    'percentage', 'estimate', 'estimated', 'posted', 'urgently', 'viewed',
    'matched', 'matching', 'recommended', 'saved', 'sponsored', 'relevance',
    'date', 'recent', 'popularity', 'distance', 'pwple', 'talen', 'taler',
    'searc', 'zoor', 'searco', 'wkata', 'lile', 'breaks', 'roadside',
})

# Strict uppercase 2-letter US state code requiring preceding city name of >= 2 characters
US_STATE_POSTAL_REGEX = re.compile(
    r"^[A-Za-z\s.-]{2,},\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)$"
)

UI_ACTIONS = re.compile(
    r"^(?:message|connect|follow|more|save|share|view|endorse|view profile|"
    r"access email|view mobile|save to list|add to sequence|log call|enrich|"
    r"open to work|hiring|verified|contact info|"
    r"all bookmarks|bookmarks|bookmarks bar|reading list|search tabs|tab groups|new tab|close tab|"
    r"extensions|manage extensions|chrome web store|add shortcut|ask gemini|side panel|"
    r"driver's license|drivers license|driver license|driving license|valid driver's license|"
    r"travel|traveling|willing to travel|travel required|travel yes|travel no|"
    r"security clearance|clearance|work authorization|authorized to work|us citizen|green card|"
    r"background check|drug test|drug screen|relocation|willing to relocate|"
    r"export|suggest update|reveal|contact profile|contact details|"
    r"contact management|similar companies|overview|employees|premium features|"
    r"scheduled emails|web visits|crm integrations|zoominfo lite|zoominfo|homepage|quick search|"
    r"home|feed|jobs|messaging|notifications|my network|business|learning|work|sent items|address book|"
    r"glassdoor|wellfound|dice|hired|lever|apply now|easy apply|save job|"
    r"refer & earn|refer and earn|refer a friend|referral program|referrals|"
    r"pending|next|previous|close|dismiss|cancel|accept|decline|ignore|"
    r"skip|retry|undo|redo|edit|delete|remove|add|create|new|open|"
    r"sign in|sign up|log in|log out|sign out|register|subscribe|"
    r"report|block|mute|unmute|pin|unpin|archive|"
    r"show less|show more|see more|see less|see all|show all|load more|"
    r"copy link|copy|paste|cut|select all|"
    r"like|love|celebrate|support|insightful|funny|curious|"
    r"reply|repost|send|forward|"
    r"endorsements|recommendations|interests|activity|highlights|"
    r"format text|format painter|aloud reader|read aloud|click to run|new new|"
    r"follow up|fb follow up|access mobile|online application|wall street oasis|"
    r"tell me what you want to do|select current row|about the job|bout the job|x cut)$",
    re.IGNORECASE,
)

PLATFORM_NAMES = frozenset({
    'simplyhired', 'linkedin', 'indeed', 'glassdoor', 'ziprecruiter',
    'apollo', 'zoominfo', 'github',
    'monster', 'careerbuilder', 'dice', 'handshake', 'wellfound',
    'angel', 'angellist', 'snagajob', 'lensa', 'jooble', 'adzuna',
    'nexxt', 'upwork', 'fiverr', 'usajobs', 'linkup', 'greenhouse',
    'lever', 'workday', 'icims', 'smartrecruiters', 'jobvite',
    'bamboohr', 'ashby', 'breezy', 'recruitee', 'talentscout',
    'talentops', 'bing', 'yahoo', 'duckduckgo'
})

PRONOUNS = re.compile(
    r"^(?:he/him|she/her|they/them|she/they|he/they)$",
    re.IGNORECASE,
)

METRICS = re.compile(
    r"\b(?:followers?|connections?|mutual|following|network)\b",
    re.IGNORECASE,
)

SCHOOL_KEYWORDS = re.compile(
    r"\b(university|college|institute|school|academy|polytechnic|penn state|"
    r"harvard|stanford|mit|oxford|cambridge|alabama|berkeley|ucla|nyu|purdue|"
    r"columbia|cornell|umass|massachusetts|bachelor|master|mba|ph\.?d|b\.?s\b|b\.?a\b|"
    r"iit\b|bits\b|caltech|insead|notre dame|virginia tech|uiuc\b|georgia tech|"
    r"usc\b|carnegie mellon|cmu\b|waterloo|imperial college|lse\b|london business school|"
    r"eth zurich|tsinghua|wharton|dartmouth|amherst|williams|yale|princeton|duke|"
    r"northwestern|vanderbilt|rice|emory|georgetown|johns hopkins|uc berkeley|"
    r"university of [a-zA-Z\s]+|[a-zA-Z\s]+ university|[a-zA-Z\s]+ institute of technology)\b",
    re.IGNORECASE,
)

DEGREE_KEYWORDS = re.compile(
    r"\b(?:bachelor(?:'s)?|master(?:'s)?|doctor(?:ate)?|ph\.?d|dphil|b\.?s\b|b\.?a\b|b\.?sc\b|b\.?eng\b|"
    r"b\.?tech\b|b\.?e\b|m\.?s\b|m\.?a\b|m\.?sc\b|m\.?eng\b|m\.?tech\b|m\.?b\.?a\b|mba\b|"
    r"associate(?:'s)?|diploma|certificate|juris doctor|j\.?d\b|m\.?d\b)\b",
    re.IGNORECASE,
)

TITLE_KEYWORDS = re.compile(
    r"\b(?:director|manager|recruiter|recruiting|sourcer|engineer|engineering|"
    r"developer|specialist|generalist|consultant|analyst|officer|lead|head|vp|president|"
    r"designer|scientist|architect|advisor|partner|technician|technologist|intern|assistant|"
    r"chairman|chairperson|chair|executive|founder|co-founder|chief|ceo|cto|cfo|coo|cro|cmo|cio|cpo|"
    r"principal|fellow|associate|administrator|coordinator|strategist|leader|counsel|"
    r"supervisor|expert|educator|instructor|teacher|professor|trainer|coach|mentor|tutor|lecturer|"
    r"writer|editor|producer|artist|marketer|accountant|auditor|lawyer|attorney|paralegal|"
    r"physician|doctor|nurse|therapist|pharmacist|practitioner|clinician|operator|representative|"
    r"advocate|agent|buyer|trader|underwriter|broker|investor|statistician|economist|researcher|scholar|"
    r"headhunter|staffing|professional|planner|dispatcher|scheduler|handler|negotiator|"
    r"evangelist|ambassador|steward|custodian|warden|ranger|pilot|captain|lieutenant|"
    r"sergeant|corporal|surveyor|estimator|appraiser|adjuster|inspector|examiner|"
    r"fabricator|welder|machinist|electrician|plumber|carpenter|painter|roofer|mechanic|"
    r"scrum\s*master|agile\s*coach|product\s*owner|business\s*owner|delivery\s*lead|release\s*manager|"
    r"proprietor|curator|archivist|librarian|author|copywriter|journalist|reporter|"
    r"actuary|chemist|biologist|physicist|geologist|dentist|hygienist|optometrist|chiropractor|"
    r"veterinarian|paramedic|fitter|millwright|pipefitter|mason|driver|chauffeur|courier|clerk)\b",
    re.IGNORECASE,
)

# ==============================================================================
# AUTHORITATIVE SEMANTIC KNOWLEDGE DICTIONARIES & TAXONOMIES
# ==============================================================================

# Comprehensive Section Headers on Profiles, Resumes, and ATS pages
SECTION_HEADERS = frozenset({
    "experience", "work experience", "professional experience", "employment history",
    "education", "academic background", "academics",
    "skills", "top skills", "technical skills", "core competencies", "skills & endorsements",
    "about", "summary", "professional summary", "about me", "overview", "bio",
    "licenses & certifications", "licenses and certifications", "certifications", "licenses",
    "recommendations", "received recommendations", "given recommendations",
    "honors & awards", "honors and awards", "awards", "honors",
    "volunteer experience", "volunteering", "volunteer",
    "publications", "patents", "projects", "featured projects", "personal projects",
    "courses", "coursework", "languages", "organizations", "interests",
    "activity", "featured", "highlights", "posts", "articles", "documents",
    "contact info", "contact details", "connections", "mutual connections",
    "people also viewed", "people you may know", "similar profiles",
})

# Workplace / Employment Types & Arrangements
WORKPLACE_TYPES_SET = frozenset({
    "full-time", "full time", "part-time", "part time",
    "contract", "contractor", "c2c", "w2", "1099",
    "internship", "intern", "co-op", "coop",
    "freelance", "freelancer", "self-employed",
    "seasonal", "temporary", "temp", "permanent",
    "hybrid", "remote", "on-site", "onsite", "in-office",
    "apprenticeship", "apprentice", "per diem",
})

# Common Technical Skills & Proficiencies (Must NOT be treated as candidate names or standalone employers)
COMMON_TECH_SKILLS = frozenset({
    "python", "java", "javascript", "typescript", "c++", "c#", "c", "golang", "go",
    "rust", "ruby", "php", "swift", "kotlin", "scala", "dart", "perl", "r", "matlab",
    "sql", "mysql", "postgresql", "postgres", "mongodb", "redis", "elasticsearch",
    "dynamodb", "cassandra", "sqlite", "mariadb", "oracle db", "snowflake", "bigquery",
    "html", "html5", "css", "css3", "sass", "scss", "tailwind", "tailwindcss",
    "react", "react.js", "reactjs", "angular", "angularjs", "vue", "vue.js", "vuejs",
    "next.js", "nextjs", "nuxt", "svelte", "node.js", "nodejs", "express", "express.js",
    "django", "flask", "fastapi", "spring", "spring boot", "asp.net", ".net", "dotnet",
    "rails", "ruby on rails", "laravel", "graphql", "rest", "rest api", "grpc",
    "docker", "kubernetes", "k8s", "helm", "terraform", "ansible", "jenkins",
    "git", "github", "gitlab", "bitbucket", "ci/cd", "devops", "mlops",
    "aws", "amazon web services", "azure", "microsoft azure", "gcp", "google cloud platform",
    "linux", "unix", "bash", "shell", "powershell", "nginx", "apache",
    "machine learning", "deep learning", "nlp", "computer vision", "llm", "genai",
    "pytorch", "tensorflow", "keras", "scikit-learn", "pandas", "numpy",
    "tableau", "power bi", "looker", "excel", "jira", "confluence", "figma",
    "agile", "scrum", "kanban", "selenium", "cypress", "playwright", "unit testing",
    "microservices", "kafka", "rabbitmq", "spark", "hadoop", "airflow",
})

# Technical skills or tools that are also common human given names or surnames
# These must not disqualify a multi-word person name (e.g. 'Sarah Jenkins', 'Ruby Martinez', 'Julia Roberts')
TECH_SKILLS_AMBIGUOUS_WITH_HUMAN_NAMES = frozenset({
    "jenkins", "ruby", "julia", "crystal", "rust", "chef", "puppet",
    "spark", "pascal", "ada", "ivy", "cliff", "gene", "graham", "perry",
    "ross", "stewart", "kelly", "clojure", "dart", "elixir", "scala", "maya",
})

# Business Departments, Disciplines & Industry Categories (Never Human Names or Commercial Employers)
DEPARTMENTS_AND_INDUSTRIES = frozenset({
    "human resources", "hr", "talent acquisition", "people operations", "people & culture",
    "information technology", "it", "technical support", "tech support",
    "quality assurance", "qa", "software quality assurance", "quality engineering",
    "software engineering", "software development", "web development", "mobile development",
    "data science", "data engineering", "data analytics", "business intelligence",
    "product management", "project management", "program management",
    "customer service", "customer support", "customer success", "client services",
    "sales & marketing", "marketing & advertising", "sales operations",
    "business development", "account management", "public relations",
    "finance & accounting", "financial services", "accounting & finance",
    "legal services", "legal & compliance", "corporate communications",
    "supply chain", "logistics and supply chain", "facilities services",
    "management consulting", "staffing & recruiting", "staffing and recruiting",
    "computer software", "internet", "consumer goods", "retail", "healthcare",
    "higher education", "hospital & health care", "telecommunications",
})

# UI Badges, Actions, and Navigation Elements
UI_BADGES_AND_ACTIONS = frozenset({
    "open to work", "open to", "actively looking", "seeking opportunities",
    "hiring", "actively hiring", "we're hiring", "were hiring",
    "linkedin member", "premium", "verified", "top voice",
    "save to pdf", "print profile", "view in sales navigator", "save in sales navigator",
    "save", "saved", "share", "follow", "following", "unfollow",
    "connect", "connected", "pending", "message", "send message", "inmail",
    "endorse", "endorsements", "recommend", "show all", "see all",
    "more", "more actions", "view profile", "view full profile",
    "apply now", "easy apply", "apply", "save job",
    "format text", "format painter", "aloud reader", "read aloud", "click to run",
    "new new", "follow up", "fb follow up", "access mobile", "ask gemini",
    "online application", "about the job", "bout the job", "x cut", "view image",
    "select current row", "0 notifications", "insert", "quick apply", "q prospect and enrich",
    "tell me what you want to do", "wall street oasis",
})

# Browser Chrome, Bookmarks, and System UI Noise
BROWSER_CHROME_NOISE = frozenset({
    "all bookmarks", "bookmarks", "bookmarks bar", "bookmark this tab", "bookmark",
    "other bookmarks", "reading list", "search tabs", "tab groups", "tab group",
    "new tab", "close tab", "reopen closed tab", "extensions", "manage extensions",
    "chrome web store", "add to chrome", "downloads", "clear browsing data",
    "history", "clear history", "settings", "settings and privacy", "default browser",
    "passwords", "autofill", "privacy and security", "sync", "turn on sync",
    "syncing to", "ask gemini", "gemini", "side panel", "show side panel",
    "add shortcut", "customize chrome", "incognito", "new incognito window",
    "guest", "guest profile", "cast", "cast to", "print", "zoom", "page zoom",
    "translate", "translate this page", "find", "find in page", "more tools",
    "task manager", "developer tools", "inspect", "view page source",
    "address bar", "omnibox", "site settings", "secure connection",
    "profile 1", "person 1", "switch account", "sign out of all accounts",
})

# Candidate Qualifications, Requirements, Checklists & Candidate Verification Attributes
# (These must NEVER be treated as candidate human names or corporate employers!)
QUALIFICATION_AND_REQUIREMENT_WORDS = frozenset({
    "driver's license", "drivers license", "driver license", "driving license", "valid driver's license",
    "driver", "drivers", "license", "licenses",
    "travel", "traveling", "willing to travel", "travel required", "travel yes", "travel no",
    "security clearance", "clearance", "secret clearance", "top secret", "ts/sci", "polygraph",
    "work authorization", "authorized to work", "us citizen", "citizenship", "green card",
    "permanent resident", "visa sponsorship", "sponsorship", "need sponsorship", "h1b", "cpt/opt", "ead",
    "background check", "drug test", "drug screen", "screening", "screened",
    "relocation", "relocate", "willing to relocate", "open to relocation",
    "notice period", "immediate joiner", "serving notice", "available immediately",
    "shift timing", "day shift", "night shift", "rotational shift", "weekend availability",
    "vaccination", "vaccinated", "health screening", "physical exam",
    "transportation", "reliable transportation", "vehicle", "commute", "overtime",
    "eligibility", "eligible", "qualifications", "qualification", "requirements", "requirement",
})

# Status Checkmark & Emoji Glyphs associated with form checks/filters
CHECKMARK_AND_STATUS_SYMBOLS = frozenset({
    "✓", "✔", "☑", "✅", "√", "✗", "✘", "❌", "❎",
    "★", "☆", "⭐", "►", "▸", "▶", "◄", "◀", "▼", "▲",
    "🚗", "✈", "🛡", "🪪", "💼", "📍", "📧", "📞", "📱", "🔗", "🔍", "🔔", "⚙", "👤", "👥", "🎯", "🏆"
})

# Bullets, dots, and list marker glyphs used for layout separation (NOT checkmarks/noise)
BULLET_AND_SEPARATOR_SYMBOLS = frozenset({
    "•", "·", "●", "○", "■", "□", "▪", "▫",
    "·", "•", "∙", "◦"
})

# Past Employer Prefixes and References (e.g. 'Ex-Google', 'Former VP at Meta')
PAST_EMPLOYER_PREFIXES = re.compile(
    r"^(?:ex[-–—\s]|former\s+|previously\s+(?:at\s+)?|past\s+|prior\s+(?:to\s+)?|alumnus\s+(?:of\s+)?|alum\s+(?:of\s+)?)",
    re.IGNORECASE,
)

# Career Availability & Transition Statuses (e.g. 'Open to opportunities', 'Available for hire')
CAREER_STATUS_PATTERN = re.compile(
    r"\b(?:open\s+to\s+(?:work|opportunities|new\s+roles|roles|offers|relocation|contracts?|projects?)|"
    r"available\s+for\s+(?:hire|work|opportunities|contracts?|freelance|consulting|new\s+challenges)|"
    r"available\s+immediately|looking\s+for\s+(?:work|opportunities|new\s+roles|jobs?)|"
    r"actively\s+(?:looking|seeking|interviewing|hiring|recruiting|open)|"
    r"seeking\s+(?:new\s+)?(?:opportunities|roles|challenges|positions?|employment|full[- ]time)|"
    r"career\s+break|on\s+(?:a\s+)?break|sabbatical|between\s+jobs|exploring\s+(?:new\s+)?opportunities|"
    r"ready\s+to\s+work|in\s+transition|transitioning\s+to|freelancer?|self[- ]employed|independent\s+consultant)\b",
    re.IGNORECASE,
)

# Taglines, Mission Slogans & Participle Verb Phrases (e.g. 'Helping startups scale', 'Building AI systems')
SLOGAN_VERB_PATTERN = re.compile(
    r"\b(?:helping|building|scaling|empowering|driving|transforming|specializing\s+in|"
    r"solving|dedicated\s+to|creating|connecting|passionate\s+about|focused\s+on|"
    r"crafting|designing|architecting|accelerating|advancing|championing|"
    r"striving\s+to|pioneering|delivering|optimizing|enabling|revolutionizing|"
    r"bringing\s+to|leading\s+teams?|growing|mentoring|elevating|spearheading)\b",
    re.IGNORECASE,
)

# UI Action Phrases, Buttons & Platform Actions (e.g. 'Show credential', 'Provide services', 'Send InMail', 'Unlock insights')
UI_ACTION_PHRASES = re.compile(
    r"\b(?:show\s+credential|show\s+all\s+\d+|show\s+all|show\s+more|show\s+less|"
    r"provide\s+services|request\s+services|see\s+services|services\s+provided|"
    r"save\s+to\s+(?:project|pdf|pipeline)|save\s+profile|add\s+note|add\s+to\s+project|"
    r"send\s+inmail|send\s+message|open\s+in\s+sales\s+navigator|view\s+in\s+sales\s+navigator|"
    r"open\s+in\s+recruiter|view\s+in\s+recruiter|share\s+profile|copy\s+link|"
    r"report\s+profile|message\s+sent|pending\s+invitation|invitation\s+sent|"
    r"endorse\s+skills?|give\s+recommendation|request\s+recommendation|"
    r"see\s+more\s+results|load\s+more|view\s+more|click\s+to\s+(?:view|skip|expand)|"
    r"unlock\s+insights?(?:\s+(?:on|about|for|with))?|unlock\s+full\s+profile|"
    r"try\s+premium|try\s+sales\s+navigator|try\s+free|learn\s+more\s+about|"
    r"feed\s+post|more\s+groups|people\s+also\s+viewed|people\s+you\s+may\s+know)\b",
    re.IGNORECASE,
)


# Languages & Language Proficiency Levels
LANGUAGE_PROFICIENCY_PATTERN = re.compile(
    r"\b(?:full\s+professional\s+proficiency|native\s+or\s+bilingual\s+proficiency|"
    r"professional\s+working\s+proficiency|elementary\s+proficiency|limited\s+working\s+proficiency|"
    r"working\s+proficiency|native\s+proficiency|bilingual\s+proficiency)\b",
    re.IGNORECASE,
)
STANDALONE_LANGUAGES = frozenset({
    "english", "spanish", "mandarin", "chinese", "hindi", "arabic", "french",
    "bengali", "portuguese", "russian", "urdu", "indonesian", "german", "japanese",
    "marathi", "telugu", "turkish", "tamil", "vietnamese", "tagalog", "korean",
    "italian", "polish", "ukrainian", "dutch", "greek", "czech", "swedish",
})

# Academic Honors, Professional Certifications & Credential Badges
CERTIFICATION_AND_HONORS_PATTERN = re.compile(
    r"\b(?:certified|certification|certifications|licenses?\s*(&|and)\s*certifications?|"
    r"aws\s+certified|pmp\s+certified|pmp\b|scrum\s+master|dean's\s+list|magna\s+cum\s+laude|"
    r"summa\s+cum\s+laude|cum\s+laude|honors?\s*(&|and)\s*awards?|test\s+scores?)\b",
    re.IGNORECASE,
)

# Technical Domains, Buzzwords, and Stacks (Multi-word skills that should not be classified as corporate employers)
TECH_DOMAINS_SET = frozenset({
    "design systems", "ui/ux", "ui / ux", "ui/ux design", "product design",
    "user experience", "user interface", "frontend", "front-end", "front end",
    "backend", "back-end", "back end", "fullstack", "full-stack", "full stack",
    "devops", "cloud computing", "cloud architecture", "infrastructure",
    "distributed systems", "microservices", "machine learning", "deep learning",
    "artificial intelligence", "data science", "data analytics", "data engineering",
    "cybersecurity", "information security", "network security", "product management",
    "project management", "agile", "scrum", "kanban", "ci/cd", "ci / cd",
    "continuous integration", "continuous deployment", "test automation",
    "quality assurance", "software architecture", "system design", "mobile development",
    "web development", "embedded systems", "firmware", "database administration",
    "site reliability engineering", "sre", "business intelligence", "generative ai",
    "large language models", "llms", "computer vision", "natural language processing", "nlp",
})


def is_tech_skill_combination(text: str) -> bool:
    """Checks whether a string is a combination of technical skills separated by &, ,, /, |, +."""
    if not text or not isinstance(text, str):
        return False
    parts = [re.sub(r"[^a-zA-Z0-9#+.]", "", p).strip().lower() for p in re.split(r"[,/|&+]|\band\b", text) if p.strip()]
    if len(parts) >= 2:
        skill_matches = sum(1 for p in parts if p in COMMON_TECH_SKILLS or p in TECH_DOMAINS_SET)
        if skill_matches >= 1 and (skill_matches / len(parts)) >= 0.5:
            return True
    return False


# Corporate Suffixes, Business Markers & Legal Forms
EXPANDED_CORP_DESIGNATORS = frozenset({
    "inc", "inc.", "llc", "ltd", "ltd.", "corp", "corp.", "corporation",
    "co", "co.", "company", "companies", "gmbh", "sa", "plc", "bv", "pvt",
    "private limited", "group", "holdings", "enterprises", "ventures", "capital",
    "partners", "associates", "technologies", "technology", "tech", "tek",
    "solutions", "services", "consulting", "consultancy", "staffing", "recruitment",
    "recruiting", "resources", "workforce", "personnel", "labs", "laboratories",
    "studio", "studios", "interactive", "digital", "media", "software", "networks",
    "network", "systems", "system", "logistics", "logix", "infotech", "analytics",
    "intelligence", "inspirations", "innovations", "dynamics", "global", "international",
    "worldwide", "industries", "management", "financial", "advisors", "cloud",
    "communications", "telecom", "pharma", "pharmaceuticals", "therapeutics",
    "biotech", "biosciences", "bank", "banking", "investments", "securities",
    "insurance", "hospital", "healthcare", "health", "foundation", "institute",
    "academy", "polytechnic", "college", "university", "school",
})

# Commercial-Only Corporate Designators (Excludes Academic and Educational institutions)
COMMERCIAL_CORP_DESIGNATORS = frozenset({
    "inc", "inc.", "llc", "ltd", "ltd.", "corp", "corp.", "corporation",
    "co", "co.", "company", "companies", "gmbh", "sa", "plc", "bv", "pvt",
    "private limited", "group", "holdings", "enterprises", "ventures", "capital",
    "partners", "associates", "technologies", "technology", "tech", "tek",
    "solutions", "services", "consulting", "consultancy", "staffing", "recruitment",
    "recruiting", "resources", "workforce", "personnel", "labs", "laboratories",
    "studio", "studios", "interactive", "digital", "media", "software", "networks",
    "network", "systems", "system", "logistics", "logix", "infotech", "analytics",
    "intelligence", "inspirations", "innovations", "dynamics", "global", "international",
    "worldwide", "industries", "management", "financial", "advisors", "advisers", "cloud",
    "communications", "telecom", "pharma", "pharmaceuticals", "therapeutics",
    "biotech", "biosciences", "bank", "banking", "investments", "securities",
})

# Commercial Corporate Legal Forms and Advisory/Consultancy Markers
# Entities containing these are strictly commercial businesses and never academic institutions
COMMERCIAL_LEGAL_AND_BIZ_MARKERS = frozenset({
    "inc", "inc.", "llc", "ltd", "ltd.", "corp", "corp.", "corporation",
    "gmbh", "sa", "plc", "bv", "pvt", "private limited", "co", "co.", "company", "companies",
    "group", "holdings", "enterprises", "ventures", "capital", "partners", "associates",
    "advisors", "advisers", "consulting", "consultancy", "solutions", "services", "staffing",
    "recruitment", "recruiting", "studios", "logistics", "firm",
})

# Prominent Corporate Brands
KNOWN_STANDALONE_CORPS = frozenset({
    "google", "microsoft", "apple", "amazon", "meta", "netflix", "salesforce",
    "oracle", "ibm", "cisco", "intel", "nvidia", "adobe", "sap", "pwc", "deloitte",
    "ey", "kpmg", "accenture", "uber", "airbnb", "stripe", "spotify", "twitter", "x",
    "linkedin", "zoominfo", "apollo", "indeed", "glassdoor", "tek inspirations",
    "kochar tech", "infosys", "wipro", "tcs", "tata consultancy services",
    "cognizant", "hcl", "tech mahindra", "capgemini", "mindtree", "l&t",
    "randstad", "robert half", "allegis", "teksystems", "apex systems", "aerotek",
    "insight global", "collabera", "kforce", "manpower", "adecco", "kelly services",
    "amazon web services", "aws", "figma", "docker", "dropbox", "github", "gitlab",
    "atlassian", "snowflake", "mongodb", "datadog", "elastic", "morgan mckinley", "myntra",
})

# Thread-safe Dynamic Runtime Knowledge Sets (Synchronized from Fleet AI Teacher without app restart)
DYNAMIC_CORPS: Set[str] = set()
DYNAMIC_NOISE: Set[str] = set()
DYNAMIC_SKILLS: Set[str] = set()
DYNAMIC_TITLES: Set[str] = set()
DYNAMIC_PERSONS: Set[str] = set()


def register_learned_entity(entity_type: str, name: str) -> bool:
    """
    Registers an autonomously learned entity from the Fleet Cloud Teacher
    into local Desktop Scout runtime memory without requiring an application restart.
    """
    if not name or not isinstance(name, str):
        return False
    clean = name.strip().lower()
    if not clean or len(clean) < 2:
        return False
    etype = entity_type.strip().upper()
    if etype == "COMPANY":
        if clean in SECTION_HEADERS or clean in WORKPLACE_TYPES_SET or clean in UI_BADGES_AND_ACTIONS:
            return False
        DYNAMIC_CORPS.add(clean)
        return True
    elif etype == "UI_NOISE":
        DYNAMIC_NOISE.add(clean)
        return True
    elif etype == "SKILL":
        DYNAMIC_SKILLS.add(clean)
        return True
    elif etype == "JOB_TITLE":
        DYNAMIC_TITLES.add(clean)
        return True
    elif etype == "PERSON":
        DYNAMIC_PERSONS.add(clean)
        return True
    return False


def get_learned_entities_stats() -> Dict[str, int]:
    """Returns counts of dynamically learned entities currently in runtime memory."""
    return {
        "companies": len(DYNAMIC_CORPS),
        "corps_count": len(DYNAMIC_CORPS),
        "ui_noise": len(DYNAMIC_NOISE),
        "skills": len(DYNAMIC_SKILLS),
        "titles": len(DYNAMIC_TITLES),
        "persons": len(DYNAMIC_PERSONS),
        "total": len(DYNAMIC_CORPS) + len(DYNAMIC_NOISE) + len(DYNAMIC_SKILLS) + len(DYNAMIC_TITLES) + len(DYNAMIC_PERSONS),
    }


def is_plausible_school(text: Optional[str]) -> bool:
    """Detects whether a candidate line represents a legitimate educational institution."""
    if not text or not isinstance(text, str):
        return False
    t = text.strip()
    if len(t) < 3 or len(t) > 90:
        return False
    if is_noise_text(t) or is_valid_location(t):
        return False
    return bool(SCHOOL_KEYWORDS.search(t))


def is_plausible_degree(text: Optional[str]) -> bool:
    """Detects whether a candidate line represents an academic degree or field of study."""
    if not text or not isinstance(text, str):
        return False
    t = text.strip()
    if len(t) < 2 or len(t) > 100:
        return False
    # Multi-word names starting with Md. or Dr. (e.g. Md Tarik, Dr Watson) are people, not degree lines
    if re.match(r"^(?:Md\.?|Dr\.?)\s+[A-Z][a-z]+", t):
        return False
    return bool(DEGREE_KEYWORDS.search(t))


def clean_job_title(text: Optional[str]) -> Optional[str]:
    """Cleans punctuation, bullets, connection degrees, list numbers, and formatting noise from job titles."""
    if not text or not isinstance(text, str):
        return None
    cleaned = text.strip()
    # Reject strings with form checkmarks or emojis
    if any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in cleaned):
        cleaned = re.sub(r"[\u2700-\u27bf\u2600-\u26ff\u2b00-\u2bff✓✔☑✅√✗✘❌★☆⭐►▸▶◄◀▼▲•·●○■□▪▫🚗✈🛡🪪💼📍📧📞📱🔗🔍🔔⚙👤👥🎯🏆]+", "", cleaned).strip()
    # Strip leading bullet/hyphen/dash/pipe/colon/asterisk/tilde/slash/punctuation
    cleaned = re.sub(r"^[\s\-_–—•·*|:;~,#>\(\)/]+", "", cleaned).strip()
    # Strip leading list numbers e.g. '1. ', '1) ', '1- '
    cleaned = re.sub(r"^\d+[\.\)\-]\s*", "", cleaned).strip()
    # Strip mashed ordinal indicators (e.g. "3Rdsenior" -> "Senior", "2ndManaging" -> "Managing")
    cleaned = re.sub(r"^\d+(?:st|nd|rd|th)\s*([A-Za-z])", lambda m: m.group(1).upper(), cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"^\d+(?:st|nd|rd|th)\s*", "", cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"\b\d+(?:st|nd|rd|th)\s*([A-Za-z])", lambda m: m.group(1).upper(), cleaned, flags=re.IGNORECASE).strip()
    # Strip trailing badges (e.g. "Verified", "Premium", "Top Voice")
    cleaned = re.sub(r"\s+\b(?:verified|premium|top\s+voice)\b.*$", "", cleaned, flags=re.IGNORECASE).strip()
    # Strip gender pronouns commonly tagged in headers e.g. '(he/him)', '(she/her)'
    cleaned = re.sub(r"\s*\((?:he/him|she/her|they/them|ze/zir|any pronouns)\)", "", cleaned, flags=re.IGNORECASE).strip()
    # Strip connection indicators e.g. '· 1st', '(2nd degree)', '2nd', '3rd+'
    cleaned = re.sub(r"\s*[\(·•|]?\s*\b\d(?:st|nd|rd|th|\+)\b(?:\s*degree)?\)?.*$", "", cleaned, flags=re.IGNORECASE).strip()
    # Strip phone numbers, emails or office/cell tags
    cleaned = re.sub(r"\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\b\d{5,}\b|\(office\)|\(cell\)", "", cleaned).strip()
    # Strip trailing ellipsis or multiple dots e.g. "...", ".."
    cleaned = re.sub(r"\.{2,}", "", cleaned).strip()
    # Strip trailing dangling hyphen/dash/pipe fragments e.g. " - Edw - ...", " - Edw", " - sud", " - ntu"
    cleaned = re.sub(r"\s*[-–—•·*|/]\s*[a-zA-Z0-9]{1,4}(?:\s*[-–—•·*|/.\s]*)*$", "", cleaned).strip()
    # Strip trailing punctuation/dashes/pipes/colons/dots/slashes/parentheses
    cleaned = re.sub(r"[\s\-_–—•·*|:;~,#<\.\(\)/]+$", "", cleaned).strip()
    # Normalize multiple whitespace
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) < 3 or not re.search(r"[a-zA-Z]", cleaned):
        return None
    # Reject if string is purely qualification or browser chrome noise
    cleaned_lower = cleaned.lower()
    if cleaned_lower in QUALIFICATION_AND_REQUIREMENT_WORDS or cleaned_lower in BROWSER_CHROME_NOISE:
        return None

    # ── OCR / Screen-Capture Corruption Detection Gate ──────────────────────
    # Reject strings with embedded @ symbols that aren't valid emails (e.g. "R@rLitrmt@")
    at_count = cleaned.count("@")
    if at_count >= 1:
        # If it looks like an email, let it pass (handled elsewhere), otherwise reject as garbled
        if not re.match(r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$", cleaned.strip()):
            return None

    # Reject strings where non-alphanumeric characters (excluding spaces, hyphens, apostrophes, commas, periods)
    # constitute > 15% of total characters — strong indicator of OCR corruption
    alpha_chars = sum(1 for c in cleaned if c.isalpha() or c.isspace() or c in "-',.")
    if len(cleaned) > 0 and alpha_chars / len(cleaned) < 0.80:
        return None

    # Reject implausible consonant clusters (5+ consonants without vowel) indicating garbled text
    if re.search(r"[bcdfghjklmnpqrstvwxyz]{5,}", cleaned, re.IGNORECASE):
        return None

    return cleaned


def is_plausible_title(text: Optional[str]) -> bool:
    """Detects whether a candidate line represents a professional job title."""
    if not text or not isinstance(text, str):
        return False
    t = clean_job_title(text) or text.strip()
    if len(t) < 3 or len(t) > 75:
        return False
    # 1. Primary Keyword / Standard Occupation Match
    if TITLE_KEYWORDS.search(t):
        return True
    # 2. Seniority Prefix + Functional Word (e.g. "Senior Account Lead", "Associate Partner")
    if re.search(r"\b(?:senior|sr|junior|jr|lead|chief|head|principal|staff|executive|associate|assistant|global|regional|group)\b", t, re.IGNORECASE):
        words = [w for w in t.split() if w.isalpha()]
        if len(words) >= 2 and not is_valid_location(t) and not is_noise_text(t):
            return True
    return False


def clean_location_text(text: Optional[str]) -> Optional[str]:
    """Cleans punctuation, bullets, timestamps, and contact info triggers from location strings."""
    if not text:
        return None
    cleaned = re.sub(r"\bcontact\s*info\b", "", text, flags=re.IGNORECASE)
    # Strip relative timestamps e.g. "4 minutes ago 0", "2 hours ago", "3d ago"
    cleaned = re.sub(r"\b\d+\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)\s*ago\b.*$", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b\d+\s*(?:m|min|h|hr|d|w|mo|y)\s*ago\b.*$", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+\d+$", "", cleaned)
    # Strip trailing delimiters with metadata, but preserve internal hyphens / en-dashes (e.g. Dallas-Fort Worth, Winston-Salem)
    cleaned = re.sub(r"(?:[·•\u00B7\u2022\u2219\u25E6|]|\s+[-–—\u2013\u2014]\s+).*$", "", cleaned)
    # Strip trailing hyphen/dash fragments e.g. " - sud", " - ntu"
    cleaned = re.sub(r"\s*[-–—]\s*[a-zA-Z]{1,4}$", "", cleaned)
    # Strip single-letter prefix before comma e.g. "D, "
    cleaned = re.sub(r"^[a-zA-Z],\s*", "", cleaned)
    # Repair common dark-mode OCR character swaps on United States
    cleaned = re.sub(r"\bUnited\s+(?:Yates|Stotes|Stutes|Sates|Stata|Statas)\b", "United States", cleaned, flags=re.I)
    cleaned = re.sub(r"\bUnit[ae]d\s+States\b", "United States", cleaned, flags=re.I)
    cleaned = re.sub(r"^[\s\-_,·•|:]+|[\s\-_,·•|:]+$", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned if len(cleaned) >= 3 else None


def is_valid_location(text: Optional[str]) -> bool:
    """
    Strict Semantic Location Validation.
    Rejects titles, industries, company suffixes, credentials, pronouns, metrics,
    and corrupted OCR fragments (e.g. 'D,id - sud', 'San ntu').
    Requires genuine geographic indicators or standard city, state/country syntax.
    """
    if not text or not isinstance(text, str):
        return False
    t = text.strip()
    if len(t) < 3 or len(t) > 80:
        return False

    # Reject OCR artifacts with internal comma without whitespace (e.g. "D,id", "San,Jose")
    if re.search(r"[a-zA-Z],[a-zA-Z]", t):
        return False

    # Reject single-letter tokens immediately before a comma (e.g. "D, id", "A, NY")
    if re.search(r"\b[a-zA-Z],\s*", t):
        return False

    # Reject dangling hyphens or fragments (e.g. "- sud", "sud -") at ends of string
    if re.search(r"\s+[-–—]\s*[a-zA-Z]{1,3}$", t) or t.startswith("-") or t.endswith("-"):
        return False

    # Reject strings with non-standard punctuation chaos or replacement chars
    if any(c in t for c in [";", ":", "?", "!", "~", "*", "=", "<", ">", "%", "\ufffd"]):
        return False

    # Words in location must be plausible words (not all short fragments)
    tokens = [tok for tok in re.split(r"[\s,.-]+", t) if tok]
    if not tokens or all(len(tok) < 3 for tok in tokens):
        return False

    # Reject pronouns & metrics
    if PRONOUNS.match(t) or METRICS.search(t):
        return False

    # Reject connection degrees (1st, 2nd, 3rd)
    if re.match(r"^[·•\s]*\d*(?:st|nd|rd|th)?(?:\s*degree)?$", t, re.IGNORECASE):
        return False

    # Reject UI actions
    if UI_ACTIONS.match(t):
        return False

    # Reject pure numbers or dates
    if re.match(r"^\d+$", t) or re.search(r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{4})\b", t, re.IGNORECASE):
        return False

    # Reject job roles, disciplines, industries, and company suffix words
    if LOCATION_REJECT_TERMS.search(t):
        return False

    # Strict US State Postal abbreviation (e.g. "San Francisco, CA", "Boise, ID")
    if US_STATE_POSTAL_REGEX.match(t):
        return True

    # Must match genuine geographic keyword
    geo_m = GEO_INDICATORS.search(t)
    if geo_m:
        # If no comma and no regional qualifiers, ensure the matched keyword encompasses the full text
        # to prevent person names like "Maria de los Angeles Gomez" or "Austin Butler" from false-matching as locations
        has_geo_qualifier = bool("," in t or re.search(r"\b(?:area|greater|metro|metropolitan|city|county|region|district|remote)\b", t, re.IGNORECASE))
        if has_geo_qualifier or t.strip().lower() == geo_m.group(0).lower():
            return True

    # Standard "City, State/Country" with 2-letter state code or standard comma separation (supporting Latin Extended diacritics)
    if re.match(r"^[A-Z\u00C0-\u024F][a-zA-Z\u00C0-\u024F\s.-]+,\s*[A-Z]{2}$", t):
        return True
    if re.match(r"^[A-Z\u00C0-\u024F][a-zA-Z\u00C0-\u024F\s.-]+,\s*[A-Z\u00C0-\u024F][a-zA-Z\u00C0-\u024F\s.-]+(?:,\s*[A-Z\u00C0-\u024F][a-zA-Z\u00C0-\u024F\s.-]+)?$", t):
        return True

    return False


def extract_connection_degree(text: Optional[str]) -> Optional[str]:
    """Extracts connection degree (1st, 2nd, 3rd, 3rd+)."""
    if not text:
        return None
    m = re.search(r"\b(1st|2nd|3rd(?:\+)?)(?!\w)", text, re.IGNORECASE)
    return m.group(1).lower() if m else None


def normalize_capture_line(line: str) -> str:
    """Normalize display characters without flattening columns or changing stored source text."""
    return unicodedata.normalize("NFC", line).translate(_CAPTURE_TRANSLATION).strip(" \r\n")


_CAPTURE_TRANSLATION = str.maketrans({"＠": "@", "｜": "|", "\u00a0": " ", "\u202f": " ", "\u200b": "", "\ufeff": ""})


def explicit_employment(line: str) -> Optional[Tuple[str, str]]:
    """Read an explicit role/employer pair from the first headline segment."""
    segment = re.split(r"[|•·]|\s+I\s+(?=(?:ex\b|former\b))", normalize_capture_line(line), maxsplit=1, flags=re.I)[0]
    pair = re.split(r"\s*@\s*|\s+at\s+", segment, maxsplit=1, flags=re.I)
    if len(pair) != 2 or EMAIL_REGEX.search(segment):
        return None
    role, company = clean_job_title(pair[0]), clean_company_name(pair[1])
    if not (role and company and is_valid_company_name(company)):
        return None
    if is_plausible_title(role):
        return role, company
    # Generalize: in "Role at VerifiedCompany", accept clean 1-4 word role not location/noise/action
    role_words = [w for w in role.split() if w]
    if 1 <= len(role_words) <= 4 and not is_valid_location(role) and not is_noise_text(role) and not UI_ACTIONS.search(role):
        return role, company
    return None


def clean_title_and_company(headline: Optional[str], raw_company: Optional[str] = None) -> Tuple[Optional[str], Optional[str]]:
    """
    Decomposes headline into clean title and employer.
    Supports '@', 'at', and multi-segment delimited headlines (e.g. 'Recruiter I · Partners Limited').
    """
    if not headline:
        return None, clean_company_name(raw_company) if raw_company else None

    h = normalize_capture_line(headline)
    explicit = explicit_employment(h)
    if explicit and not raw_company:
        return explicit
    # Split headline into pipe/bullet/en-dash delimited segments
    segments = [s.strip() for s in re.split(r"\s*[|•·\u2022\u00B7]\s*", h) if s.strip()]
    if not segments:
        return None, clean_company_name(raw_company) if raw_company else None

    best_title = None
    best_company = raw_company

    for seg in segments:
        # Check if segment has explicit '@' or 'at'
        if re.search(r"\s+@\s*(?=\w)", seg):
            parts = re.split(r"\s+@\s*(?=\w)", seg, maxsplit=1)
            t_cand = clean_job_title(parts[0])
            c_cand = parts[1].strip() if len(parts) > 1 else ""
            if t_cand and not is_plausible_title(t_cand):
                try:
                    from .neural_lexicon_repair import lexicon_repair
                    rep_t, rep_score = lexicon_repair.repair_title(t_cand)
                    if rep_score >= 0.78 and is_plausible_title(rep_t):
                        t_cand = rep_t
                except Exception:
                    pass
            cleaned_c = clean_company_name(c_cand) if c_cand else None
            is_valid_c = cleaned_c and is_valid_company_name(cleaned_c)
            if not best_title and t_cand:
                if is_plausible_title(t_cand) or (is_valid_c and 1 <= len(t_cand.split()) <= 4 and not is_valid_location(t_cand) and not is_noise_text(t_cand) and not UI_ACTIONS.search(t_cand)):
                    best_title = t_cand
            if not best_company and is_valid_c:
                best_company = cleaned_c
        elif re.search(r"\s+at\s+", seg, re.IGNORECASE):
            parts = re.split(r"\s+at\s+", seg, maxsplit=1, flags=re.IGNORECASE)
            t_cand = clean_job_title(parts[0])
            c_cand = parts[1].strip() if len(parts) > 1 else ""
            if t_cand and not is_plausible_title(t_cand):
                try:
                    from .neural_lexicon_repair import lexicon_repair
                    rep_t, rep_score = lexicon_repair.repair_title(t_cand)
                    if rep_score >= 0.78 and is_plausible_title(rep_t):
                        t_cand = rep_t
                except Exception:
                    pass
            cleaned_c = clean_company_name(c_cand) if c_cand else None
            is_valid_c = cleaned_c and is_valid_company_name(cleaned_c)
            if not best_title and t_cand:
                if is_plausible_title(t_cand) or (is_valid_c and 1 <= len(t_cand.split()) <= 4 and not is_valid_location(t_cand) and not is_noise_text(t_cand) and not UI_ACTIONS.search(t_cand)):
                    best_title = t_cand
            if not best_company and is_valid_c:
                best_company = cleaned_c
        else:
            # Segment has NO '@' and NO 'at'
            t_cand = clean_job_title(seg)
            if t_cand and not is_plausible_title(t_cand):
                try:
                    from .neural_lexicon_repair import lexicon_repair
                    rep_t, rep_score = lexicon_repair.repair_title(t_cand)
                    if rep_score >= 0.78 and is_plausible_title(rep_t):
                        t_cand = rep_t
                except Exception:
                    pass
            if not best_title and t_cand and is_plausible_title(t_cand):
                best_title = t_cand
            elif best_title and not best_company:
                # If title is already found, check if this subsequent segment is a plausible company
                c_cand = clean_company_name(seg)
                if c_cand and is_valid_company_name(c_cand) and not is_plausible_title(c_cand) and not is_valid_location(c_cand):
                    best_company = c_cand

    # If best_title is still not found, check the first segment if plausible
    if not best_title and segments:
        first_t = clean_job_title(segments[0])
        if (
            first_t
            and not is_noise_text(first_t)
            and not is_valid_location(first_t)
            and not is_valid_person_name(first_t)
            and is_plausible_title(first_t)
        ):
            best_title = first_t

    if best_title:
        best_title = clean_job_title(best_title)
        # Never allow a person's name or UI control to be returned as their job title
        if is_valid_person_name(best_title) or not is_plausible_title(best_title):
            best_title = None

    if best_company:
        best_company = clean_company_name(best_company)
        # Never allow a job board or platform to be returned as an employer
        if best_company and best_company.lower() in PLATFORM_NAMES:
            best_company = None

    return best_title or None, best_company or None


DATE_RANGE_PATTERN = re.compile(
    r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{4})\b.*\b(?:present|\d{4})\b",
    re.IGNORECASE,
)

WORKPLACE_TYPES = re.compile(
    r"\b(?:full-time|contract|part-time|internship|freelance|apprenticeship|seasonal|hybrid|remote|on-site)\b",
    re.IGNORECASE,
)


def clean_company_name(comp: Optional[str]) -> Optional[str]:
    """Cleans employment type, bullets, contact info, and UI triggers from company strings."""
    if not comp:
        return None
    cleaned = comp.strip()
    # Strip leading bullet/hyphen/dash/pipe/colon/asterisk/tilde/punctuation
    cleaned = re.sub(r"^[\s\-_–—•·*|:;~,#>]+", "", cleaned).strip()
    # Strip leading notification numbers or badges e.g. "54 | ", "(54) ", "[12] ", "(1) "
    cleaned = re.sub(r"^(?:[\(\[]\d+\+?[\)\]]\s*[|•·–—\-:]?\s*|\d+\s*[|•·–—\-:]\s*)+", "", cleaned).strip()
    cleaned = re.sub(r"^Current\s*company:\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\. Click to skip.*$", "", cleaned, flags=re.IGNORECASE)

    # OCR Artifact & Kerning Degradation Repair for Corporate Names
    cleaned = re.sub(r"\b[iIlL1]hited\b", "Limited", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[iIlL1]mited\b", "Limited", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[uU]n[iIlL1]ted\b", "United", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[hH]o[lIL1]dings?\b", "Holdings", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[tT]echno[lIL1]ogies\b", "Technologies", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[sS]o[lIL1]utions?\b", "Solutions", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[sS]erv[iIlL1]ces?\b", "Services", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[iI]nternationa[lIL1]\b", "International", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[pP]vt\.?\s*[lL1]td\.?\b", "Pvt Ltd", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[cC]0(?:\.|\b)", "Co.", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\.{2,}", ".", cleaned)
    # Strip LinkedIn '+ N more' affiliation pill suffix e.g. 'Temporary Staffing Professionals + 1 more'
    cleaned = re.sub(r"\s*\+\s*\d+\s*(?:more)?\b.*$", "", cleaned, flags=re.IGNORECASE).strip()
    # Strip contact info and connection/follower metric counts without stripping brand names containing 'Connections' (e.g. Business Connections Inc)
    cleaned = re.sub(r"\b(?:contact\s*info|contact\s*details|\d+\+?\s*connections?|mutual\s*connections?|followers?\s*[:\d])\b.*$", "", cleaned, flags=re.IGNORECASE).strip()
    # Reject lines that are explicitly social-proof attribution (e.g. 'Followed by Kritika')
    if re.search(r"^(?:followed\s+by|mutual\s+connections?)\b", cleaned, flags=re.IGNORECASE):
        return None
    cleaned = re.sub(
        r"\s*[·•|]\s*(?:full-time|contract|part-time|internship|freelance|apprenticeship|seasonal|hybrid|remote|on-site).*",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()
    cleaned = re.sub(r"[·•|].*$", "", cleaned).strip()
    # Strip trailing punctuation, brackets, and OCR garbage suffixes e.g. "-(/p", "/p", "- sud"
    cleaned = re.sub(r"\s*[-–—/\\|]+\s*[a-zA-Z0-9]{1,3}$", "", cleaned).strip()
    # Strip trailing concatenated action verbs (e.g. "Bayside SolutionsConnect" -> "Bayside Solutions")
    cleaned = re.sub(r"(?:Connect|Follow|Message|View|Apply|Easy Apply|Save|Endorse)$", "", cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"^[\s\-_,·•|:;()\[\]{}]+|[\s\-_,·•|:;()\[\]{}]+$", "", cleaned).strip()

    if len(cleaned) < 2:
        return None
    cleaned_lower = cleaned.lower()
    if cleaned_lower in PLATFORM_NAMES or cleaned_lower in UI_BADGES_AND_ACTIONS or UI_ACTIONS.match(cleaned):
        return None
    if cleaned_lower in {
        "click to run", "about the job", "bout the job", "x cut", "view image",
        "select current row", "0 notifications", "insert", "gmaii",
        "q tell me what you want to do", "quick apply", "q prospect and enrich",
        "wall street oasis", "view my services"
    }:
        return None
    if cleaned_lower in BROWSER_CHROME_NOISE or cleaned_lower in QUALIFICATION_AND_REQUIREMENT_WORDS:
        return None
    if re.match(r"^(?:all|every|other|another|any)\s+(?:bookmarks?|tabs?|windows?|files?|profiles?|candidates?|pages?|apps?|tools?|items?|results?|shortcuts?|folders?)$", cleaned_lower):
        return None
    if any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in cleaned):
        return None
    if PAST_EMPLOYER_PREFIXES.search(cleaned):
        return None
    if CAREER_STATUS_PATTERN.search(cleaned):
        return None
    if UI_ACTION_PHRASES.search(cleaned):
        return None
    if LANGUAGE_PROFICIENCY_PATTERN.search(cleaned) or cleaned.lower() in STANDALONE_LANGUAGES:
        return None
    if CERTIFICATION_AND_HONORS_PATTERN.search(cleaned):
        return None
    if cleaned.lower() in TECH_DOMAINS_SET or is_tech_skill_combination(cleaned):
        return None
    if SLOGAN_VERB_PATTERN.search(cleaned):
        return None

    # ── OCR / Screen-Capture Corruption Detection Gate ──────────────────────
    # Reject strings with embedded @ symbols (e.g. "R@rLitrmt@", "Atrl@")
    if "@" in cleaned:
        return None

    # Reject strings with excessive non-alphanumeric content (>20% non-alpha, excluding spaces and common corporate punctuation)
    alpha_chars = sum(1 for c in cleaned if c.isalpha() or c.isspace() or c in "-',.&")
    if len(cleaned) > 0 and alpha_chars / len(cleaned) < 0.80:
        return None

    # Reject very short company names (<=5 chars) with implausible consonant clusters — likely garbled OCR
    # e.g. "Atrl" (trl cluster), "Brtns" (rtns cluster). Real short names (Dell, Uber, Meta, SAP) don't have 3+ consonant runs.
    if len(cleaned) <= 5 and cleaned.isalpha():
        consonant_run = 0
        max_consonant_run = 0
        for c in cleaned.lower():
            if c not in "aeiou":
                consonant_run += 1
                max_consonant_run = max(max_consonant_run, consonant_run)
            else:
                consonant_run = 0
        if max_consonant_run >= 3:
            return None

    return cleaned


def is_valid_company_name(text: Optional[str]) -> bool:
    """Validates whether a candidate string is a plausible company name."""
    if not text:
        return False
    t = text.strip()
    if len(t) < 2 or len(t) > 60:
        return False

    t_lower = t.lower()
    if t_lower in PLATFORM_NAMES:
        return False

    # 1. Reject disallowed special characters that never belong in corporate entity names
    disallowed_chars = set(r"{}\|<>+*~`^$%;?")
    if any(c in disallowed_chars for c in t):
        return False

    # 2. Reject unbalanced parentheses or brackets (e.g. "IAou-(/p", "Google (US", "Acme]")
    if t.count("(") != t.count(")") or t.count("[") != t.count("]"):
        return False

    # 3. Reject consecutive punctuation or punctuation salad (e.g. "-(/p", "--", "..", "-[", "]/")
    if re.search(r"[-–—/()\[\]#@!~*^<>_+=:;?]{2,}", t):
        return False

    # 4. Reject invalid forward slash usage (e.g. "-(/p", "/p", "Acme/")
    if "/" in t:
        if re.search(r"/[^\w\s]|[^\w\s]/|/\w{1,2}\b|/\s*$|^\s*/", t):
            return False
        if not re.search(r"\b[A-Za-z0-9]+\s*/\s*[A-Za-z0-9]+\b", t):
            return False

    # 5. Reject punctuation glued to letters without proper formatting (e.g. "-(/p", "Acme[p")
    if re.search(r"[-–—/\\(]\w$", t) or re.search(r"[a-zA-Z][\[/][a-zA-Z]", t) or re.search(r"[\]/][a-zA-Z]", t):
        return False

    # 6. Punctuation ratio: non-alphanumeric, non-space characters cannot exceed 22% of total length
    punct_count = sum(1 for c in t if not c.isalnum() and not c.isspace())
    if len(t) > 0 and (punct_count / len(t)) > 0.22:
        return False

    # Reject window titles, platform URLs, and navigation/inbox patterns
    if " | linkedin" in t_lower or " - linkedin" in t_lower or t_lower.endswith("linkedin") or "linkedin.com" in t_lower:
        return False

    # Reject email/inbox, mailings, and chat/message titles
    if any(m in t_lower for m in ["inbox", "mailings", "domain search", "messaged you", "active window", "overview", "candidate card", "quick easy prompt"]):
        return False

    # Reject notification counters e.g. (121), (2), (54)
    if re.search(r"\(\d+\+?\)", t):
        return False

    # Reject truncated strings ending with ellipses e.g. "54 Ri Ht...", "abhish..."
    if t.endswith("...") or t.endswith("..") or re.search(r"\.{2,}", t):
        return False

    # Reject leading notification digits e.g. "355 M Inbox", "54 Ri"
    if re.match(r"^\d+\s+[A-Za-z0-9]\b", t):
        return False

    # Reject OCR misreads of UI words / buttons (e.g. "orotile", "orofile", "protile", "profle", "cannect", "messege")
    if re.search(r"\b(?:orotile|orofile|protile|profle|profies|cannect|messege|inmail|fllow)\b", t_lower):
        return False

    # Reject short words that are pronouns, prepositions, or OCR fragments (e.g. "My", "In", "At", "By", "To", "iHHI")
    # Exempt globally recognized 2-letter corporations (3M, HP, EY, BP, GE)
    if len(t) <= 2 and t_lower not in {"3m", "hp", "ey", "bp", "ge"}:
        return False
    if t_lower in {"my", "to", "in", "at", "by", "we", "he", "me", "us", "it", "or", "if", "on", "as", "an", "so", "no", "up", "do", "go", "is", "be"}:
        return False

    # Reject common filler words or pronouns as standalone company names
    if t_lower in {"any", "some", "every", "all", "none", "each", "both", "either", "neither", "other", "another"}:
        return False

    # Reject OCR artifacts with repeated letters or barcode-like patterns e.g. "iHHI", "lIllI", "|||"
    if re.match(r"^[iIl1|Hh]{3,}$", t):
        return False

    # Reject unicode replacement character
    if "\ufffd" in t or "\\ufffd" in t or "\uFFFD" in t:
        return False

    # Reject email addresses or web paths mistaken as companies
    if "@" in t or "http://" in t or "https://" in t or "www." in t or "/app/" in t_lower or "/chat/" in t_lower:
        return False

    # ===== Strict OCR Corruption & Mixed Casing Glitch Filter =====
    # Real company names do NOT have lowercase followed by multiple uppercase letters (e.g. "cotAMt")
    # Real company names do NOT end with a single uppercase letter after lowercase (e.g. "fiM")
    comp_tokens = t.split()
    for tok in comp_tokens:
        clean_tok = re.sub(r"[^a-zA-Z]", "", tok)
        if not clean_tok:
            continue
        # Lowercase followed by 2+ uppercase letters (e.g. "cotAMt", "teSTing"), exempting AI brandings (e.g. "OpenAI")
        if re.search(r"[a-z]+[A-Z]{2,}", clean_tok):
            if not (clean_tok.endswith("AI") and re.match(r"^[A-Za-z][a-z]+AI$", clean_tok)):
                return False
        # 2+ lowercase letters followed by single uppercase at end (e.g. "fiM", "producT")
        if len(clean_tok) >= 3 and re.search(r"^[a-z]{2,}[A-Z]$", clean_tok):
            return False
        # Interior uppercase alternation chaos (e.g. "cOtAmT")
        if re.search(r"[a-z][A-Z][a-z][A-Z]", clean_tok):
            return False
        # Starts with lowercase then 2+ uppercase (e.g. "cOTamt")
        if re.search(r"^[a-z][A-Z]{2,}", clean_tok):
            return False
        # Word starting with 2+ uppercase followed by 2+ lowercase (OCR glyph noise like "IAou", "GBre", "ZXop")
        if re.match(r"^[A-Z]{2,}[a-z]{2,}$", clean_tok):
            # Allow recognized acronym-prefix corporate brands (JPMorgan, ITworld, HRblock, etc.)
            tok_lower = clean_tok.lower()
            if tok_lower not in {"unesco", "unicef", "naacp", "unhcr"} and not re.match(r"^(?:JP|IT|HR|RE|US|UK)[A-Z]?[a-z]+$", clean_tok):
                return False

    # Reject if ALL tokens are short filler words or OCR fragments (e.g. "cotamt fim any")
    if all(tok.lower() in {"cotamt", "fim", "any", "the", "and", "or", "in", "of", "to", "a", "an", "is", "for"} for tok in comp_tokens):
        return False

    # Reject OCR misreadings of "Contact info" or LinkedIn UI text
    if any(phrase in t_lower for phrase in [
        "cotamt", "fim any", "cotamt fim", "contact info", "cotamt fim any",
        "contact details", "contact profile", "mutual connections",
        "see all connections", "people also viewed",
    ]):
        return False

    # Reject imperative UI action verb + noun phrases (e.g. "Find companies", "Search people",
    # "Browse jobs", "View all candidates", "Add connections", "Get leads", "Explore profiles")
    # These are navigation buttons / links on sourcing platforms, NOT corporate entity names.
    if re.match(
        r"^(?:find|search|browse|explore|filter|view|see|show|get|add|save|export|reveal|suggest|import|manage|create|edit|remove|delete|download|upload|sort|select|request|send|copy|paste|join|leave|open|close|track|monitor|compare|match|assign|update|refresh|clear|reset|apply|submit|try|start|discover|access)\s+"
        r"(?:(?:all|my|the|new|more|your|our|recent|available|other|these|those|some|any|every)\s+)?"
        r"(?:companies|company|people|persons?|jobs?|leads?|profiles?|candidates?|contacts?|connections?|members?|teams?|projects?|accounts?|lists?|groups?|results?|emails?|numbers?|data|records?|reports?|sources?|industries?|skills?|roles?|titles?|searches?|filters?|alerts?|notes?|tags?|files?|documents?|folders?|templates?|tasks?|bookmarks?|tabs?|windows?|pages?|shortcuts?|items?|tools?|apps?)\b",
        t_lower,
    ):
        return False

    # Check against authoritative Browser Chrome Noise and Candidate Qualifications
    if t_lower in BROWSER_CHROME_NOISE or t_lower in QUALIFICATION_AND_REQUIREMENT_WORDS:
        return False
    if any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in t):
        return False
    if re.match(r"^(?:all|every|other|another|any)\s+(?:bookmarks?|tabs?|windows?|files?|profiles?|candidates?|pages?|apps?|tools?|items?|results?|shortcuts?|folders?)$", t_lower):
        return False
    if re.match(r"^(?:all|every|other|another)\s+", t_lower) and not has_comp_org_suffix and t_lower not in KNOWN_STANDALONE_CORPS:
        return False

    # Reject social proof lines (e.g. 'Followed by Kritika', '1 mutual connection')
    if re.search(r"\b(?:followed\s+by|mutual\s+connections?|connections?\s+in\s+common|people\s+you\s+may)\b", t_lower):
        return False

    # ===== Chrome / Browser / System UI Noise Blocklist =====
    # These are UI elements that OCR frequently misreads as company names
    chrome_ui_noise = {
        "ask gemini", "gemini", "apps", "search", "more tools", "new tab",
        "bookmarks", "all bookmarks", "bookmarks bar", "downloads", "history", "extensions", "settings",
        "reading list", "side panel", "tab groups", "chrome web store",
        "customize chrome", "incognito", "cast", "print", "find",
        "zoom", "translate", "passwords", "autofill", "privacy",
        "sync", "about chrome", "help", "exit", "quit",
        "admin settings", "find people", "more actions",
        # LinkedIn UI noise
        "rmt (you)", "(you)", "connect", "message", "follow",
        "linkedin premium", "linkedin recruiter", "try premium",
        "cotamt", "cotamt fim any", "cotamt fim", "fim any", "fim",
        "contact info", "contact details", "contact management",
        # System / taskbar noise
        "ultraviewer", "teamviewer", "anydesk", "task manager",
        "file explorer", "command prompt", "powershell", "terminal",
        # Chat & Collaboration noise
        "microsoft teams", "teams", "google chat", "slack", "new chat",
        "recent chats", "business intelligence", "busmess inteligence",
        "pinned messages", "chat files", "posts", "activity", "calendar",
        "channel notifications", "general", "recent", "chat",
        # Sourcing / OCR noise words and truncated fragments
        "ctv-", "ctv", "gmai", "ynai", "outbok", "dahyaa", "ryzir", "ryzirk",
        "azusasolutions", "azusasdutions", "azusasdgtions", "impresiviwalth",
        "tnnsowceiic", "oracbcontractors", "oraciecontractors", "epnec metrcvolitan",
        "houstadt", "caudting", "javiles", "supertsi", "stcu", "malik", "jain",
        "hdlstadt ca-aating", "hdlstadt", "paladininc",
        "krit", "kritik", "kritil", "kritika", "soh off", "techr", "ssinc", "sisinc", "q search",
        # Bogus UI & navigation noise
        "home", "feed", "jobright", "chatgpt", "turboscribe", "email id table",
        "ats", "at", "guided search", "guided search partners", "i'm locking",
        "homepage", "inbox", "messaging", "notifications", "my network", "jobs",
        "for business", "learning", "me", "sent items", "address book", "format text",
        "chelsie walsh", "kelly moran", "jeff thomas", "brenda geisler",
    }
    if t_lower in chrome_ui_noise:
        return False

    # Single-word companies under 4 characters are almost always OCR fragments unless on whitelist
    if len(comp_tokens) == 1 and len(t) < 4:
        valid_short_corps = {"ibm", "sap", "pwc", "hp", "ey", "bp", "ge", "att", "ups", "aws", "bnp", "dhl", "adp", "3m", "8x8"}
        if t_lower not in valid_short_corps:
            return False

    # Single-word strings under 8 characters that match known human name fragments or social proof noise
    if len(comp_tokens) == 1 and t_lower in {"krit", "kritik", "kritil", "kritika", "malik", "jain", "moh", "abhishek"}:
        return False

    # Single-word all-lowercase strings under 6 characters that are not known corporate abbreviations
    # are almost always OCR name fragments (e.g. "krit" from "Kritika", "jain", "moh")
    if len(comp_tokens) == 1 and len(t) <= 5 and t == t_lower:
        valid_short_corps_lower = {"ibm", "sap", "pwc", "att", "ups", "aws", "bnp", "dhl", "adp", "3m", "8x8", "abb", "nab", "ing", "ubs", "aia", "aig", "aon", "bdo", "dbs", "dkb", "esb", "ifm", "ihi", "ing", "mtu", "nab", "ned", "ntt", "oci", "ptt", "rtl", "ses", "sky", "tui", "xpo", "yum"}
        if t_lower not in valid_short_corps_lower:
            return False

    # Reject strings starting or ending with special characters or trailing digits (OCR artifacts like "%iApps", "-5", "System;", "281-")
    if t[0] in "-–—_%#@!~`^&*()[]{}<>|\\;:\"'/?.,":
        return False
    # Allow trailing period if it is a recognized corporate abbreviation suffix (e.g. Inc., Corp., Ltd., Co.)
    if t.endswith("."):
        if not re.search(r"\b(inc|corp|ltd|co|llc|plc|pvt|gmbh|ag|sa|nv|lp|pc|kk|bv|pty)\.$", t_lower):
            return False
    elif t[-1] in "-–—_%#@!~`^&*()[]{}<>|\\;:\"'/?.,":
        return False
    known_digit_corps = {"level 3", "factor 75", "studio 54", "3m", "8x8", "carbon3d", "360learning", "web3", "s3",
                          "channel 4", "route 66", "formula 1", "studio 1", "365 media", "724 solutions", "1000heads",
                          "unit 4", "unit4", "g2", "h2o", "k2", "c3", "v2", "s4", "pi3"}
    if t[-1].isdigit():
        if t_lower not in known_digit_corps and not re.search(r"\b(?:level|factor|studio|channel|route|formula|unit|phase|stage|version|tier|gen|series|step|lab|group)\s*\d+\b", t_lower):
            return False
    if any(c in t for c in [";", ":", "?", "!", "~", "*", "=", "<", ">"]):
        return False
    # Reject strings containing actual phone numbers (7+ digits with separators, e.g. "281-555-1234", "5551234567")
    # Allow companies with numeric branding (e.g. "724 Solutions", "365 Media", "1000heads")
    if re.search(r"\b\d{3,}[-.\s]\d{3,}[-.\s]?\d{0,4}\b", t) or re.search(r"\b\d{7,}\b", t):
        return False
    # Reject strings containing individual professional job titles (e.g. "Cindy Davis Consultant", "Senior Software Engineer") unless corporate designators present
    has_comp_org_suffix = bool(re.search(r"\b(?:group|partners|associates|consulting|consultancy|advisors?|advisers?|agency|capital|systems|inc|llc|corp|board|holdings|services|solutions|firm|network|staffing|recruitment|recruiting|resourcing|talent|search|executive|ventures|labs?|studio|works|collective)\b", t, re.IGNORECASE))
    if not has_comp_org_suffix and re.search(
        r"\b(?:consultant|recruiter|sourcer|coordinator|advisor|adviser|specialist|manager|director|"
        r"officer|engineer|engineering|developer|architect|designer|analyst|scientist|researcher|"
        r"lead|leader|head\s+of|vp|president|founder|co-founder|chief|ceo|cto|cfo|coo|cro|cmo|"
        r"principal|fellow|associate|administrator|supervisor|expert|educator|instructor|"
        r"teacher|professor|trainer|coach|writer|editor|producer|artist|marketer|accountant|"
        r"auditor|lawyer|attorney|physician|doctor|nurse|practitioner|representative|advocate|"
        r"agent|buyer|trader|underwriter|broker|intern|internship|trainee|apprentice)\b",
        t,
        re.IGNORECASE,
    ):
        return False

    # Reject standalone department abbreviations or isolated 2-letter tokens
    if t_lower in {"it", "hr", "qa", "pr", "ai", "ml", "bi", "ui", "ux", "rd", "pm", "is"}:
        return False

    # Reject pure numeric or very short alphanumeric strings (like "-5", "IT", "aa")
    # Exempt valid brands with digits e.g. "8x8", "3M"
    stripped_alpha = re.sub(r"[^a-zA-Z]", "", t)
    if len(stripped_alpha) < 2 and t_lower not in known_digit_corps:
        return False

    # Reject system/desktop identifiers (e.g. "DESKTOP-GMM7KIN (130891427) UltraViewer")
    if re.match(r"^DESKTOP-", t, re.IGNORECASE):
        return False

    # Reject strings containing system/remote desktop identifiers
    if any(sw in t_lower for sw in ["ultraviewer", "teamviewer", "anydesk", "desktop-"]):
        return False

    # Reject OCR artifacts with excessive special characters (>30% non-alphanumeric)
    non_alpha = sum(1 for c in t if not c.isalnum() and c not in " &.,'-/")
    if len(t) > 0 and non_alpha / len(t) > 0.3:
        return False

    # Words in company name >= 4 characters must contain at least one vowel
    # Exception: Known consonant-cluster corporate abbreviations (KPMG, HSBC, NYSE, etc.)
    CONSONANT_CLUSTER_CORPS = {"kpmg", "hsbc", "nyse", "lvmh", "cbre", "csfb", "dtcc", "bnsf", "kpmg", "bbva", "dksh", "cpfl", "cppib", "nflx", "splk", "ftnt", "crwd", "pltr", "twtr", "msft", "goog", "nvda", "tsmc"}
    for tok in comp_tokens:
        clean_tok = re.sub(r"[^a-zA-Z]", "", tok)
        if len(clean_tok) >= 4 and not re.search(r"[aeiouyAEIOUY]", clean_tok):
            if clean_tok.lower() not in CONSONANT_CLUSTER_CORPS:
                return False

    # Civic, government, institutional organizations that may contain geographic names (e.g. City and County of San Francisco, Port of Oakland)
    is_civic_or_org = bool(re.search(
        r"\b(?:city\s+and\s+county|city\s+of|county\s+of|state\s+of|port\s+of|department\s+of|"
        r"department|commission|authority|administration|district|foundation|institute|hospital|"
        r"health\s+system|schools?)\b",
        t,
        re.IGNORECASE,
    ))
    if not is_civic_or_org and is_valid_location(t):
        return False
    if is_noise_text(t):
        return False
    if DATE_RANGE_PATTERN.search(t):
        return False
    # Reject currency symbols and compensation / rate patterns (e.g. "$80 - $85 an hour", "€50k", "£40/hr")
    if any(c in t for c in ["$", "€", "£", "₹", "¥", "%"]):
        return False
    if re.search(r"\b(?:hour|an hour|per hour|hourly|salary|annually|per year|w2|c2c|1099|background check|drug test|clearance required)\b", t, re.IGNORECASE):
        return False

    # Reject phone/contact channel noise (e.g. "CTV- Phone", "CTV-", "Phone", "Mobile", "Call", "Email", "Grnail", "Gmai", "Ynai")
    if re.search(r"\b(?:phone|mobile|cell|telephone|call|email|e-mail|gmail|grnail|gmai|ynai|yahoo|hotmail|outlook)\b", t, re.IGNORECASE):
        return False
    if re.match(r"^(?:ctv|tel|ph|fx|mob)[\s\-_:]", t, re.IGNORECASE) or t.lower() in {"ctv-", "ctv", "phone", "email"}:
        return False

    # Reject chat status and system phrases (e.g. "History is on", "Active now", "Turn off history")
    if re.search(r"\b(?:history is on|history is off|active now|offline|online|typing|seen at|last seen|joined the chat)\b", t, re.IGNORECASE):
        return False

    # Reject social proof, connections, and activity lines (unless corporate suffix present like "Business Connections Inc")
    if not has_comp_org_suffix and re.search(
        r"\b(?:followed by|mutual connection|connections|followers|people you may know|"
        r"talks about|activity|show all|see all|shared by|reposts|profile views|"
        r"connect|message|view full profile|more profiles)\b",
        t,
        re.IGNORECASE,
    ):
        return False

    # Reject past employer prefixes and references (e.g. "Ex-Google", "Former Meta", "Previously at Apple")
    if PAST_EMPLOYER_PREFIXES.search(t):
        return False

    # Reject career availability, transition, and status lines (e.g. "Open to opportunities", "Available for hire", "Career break")
    if CAREER_STATUS_PATTERN.search(t):
        return False

    # Reject personal mission statements, taglines, and verb/participle phrases (e.g. "Helping startups scale", "Building AI systems")
    if SLOGAN_VERB_PATTERN.search(t):
        return False

    # Reject UI action phrases and buttons (e.g. "Show credential", "Provide services", "Send InMail", "Save to project")
    if UI_ACTION_PHRASES.search(t):
        return False

    # Reject languages and proficiency levels (e.g. "English", "Full professional proficiency")
    if LANGUAGE_PROFICIENCY_PATTERN.search(t) or t_lower in STANDALONE_LANGUAGES:
        return False

    # Reject academic honors, certifications, and licenses (e.g. "Honors & Awards", "AWS Certified", "PMP Certified")
    if CERTIFICATION_AND_HONORS_PATTERN.search(t):
        return False

    # Reject tech domains and multi-skill combinations (e.g. "Design Systems", "React & TypeScript", "Distributed Systems")
    if not has_comp_org_suffix and (t_lower in TECH_DOMAINS_SET or is_tech_skill_combination(t)):
        return False

    # Reject generic placeholder and non-employer designations
    if t_lower in {"none", "n/a", "na", "not applicable", "unknown", "confidential", "self", "freelance", "self-employed", "stealth", "stealth startup", "private", "undisclosed", "null"}:
        return False

    # Reject Resume / Profile Section Headers (e.g. "Experience", "About", "Skills", "Education")
    if t_lower in SECTION_HEADERS:
        return False

    # Reject Workplace / Employment Types (e.g. "Full-time", "Contract", "Hybrid", "Remote", "On-site")
    if t_lower in WORKPLACE_TYPES_SET:
        return False

    # Reject Common Tech Skills as standalone employers (e.g. "Python", "Java", "Kubernetes")
    # Exception: Recognized corporations that coincide with platform/product brands
    if t_lower in COMMON_TECH_SKILLS and t_lower not in KNOWN_STANDALONE_CORPS and t_lower not in {"sap", "oracle", "salesforce", "microsoft", "google", "aws", "apple", "amazon web services", "figma", "docker", "dropbox", "github", "gitlab", "stripe"}:
        return False

    # Reject Department / Industry names (e.g. "Human Resources", "Information Technology")
    if t_lower in DEPARTMENTS_AND_INDUSTRIES:
        return False

    # Reject UI Badges and Actions (e.g. "Open to work", "Hiring", "LinkedIn Member")
    if t_lower in UI_BADGES_AND_ACTIONS:
        return False

    # Reject Educational degrees and schools (unless civic/hospital context or explicit corporate designator present)
    if is_plausible_degree(t):
        return False
    if not is_civic_or_org and not has_comp_org_suffix and is_plausible_school(t):
        return False

    # Pure job titles are not company names unless they contain explicit corporate/org identifiers
    has_comp_suffix = bool(re.search(r"\b(?:inc|llc|ltd|corp|corporation|technologies|group|partners|holdings|labs|studio|ventures|consulting|agency|capital|systems|staffing|recruitment|recruiting|resourcing|executive|collective|works)\b", t, re.IGNORECASE))
    if not has_comp_suffix and is_plausible_title(t):
        return False

    # Strict Mutual Exclusivity with Human Person Names:
    # If string is a clean human person name (e.g. "Abhishek Jadon", "Mohit Tiwari", "John Smith")
    # and possesses NO corporate designators or corporate legal suffixes, and is NOT in KNOWN_STANDALONE_CORPS,
    # it is a candidate's personal name and MUST NOT be classified as a company!
    comp_tokens_lower = {re.sub(r"[^a-zA-Z0-9]", "", tok).lower() for tok in comp_tokens if tok}
    has_any_corp_marker = (
        t_lower in KNOWN_STANDALONE_CORPS
        or t_lower in DYNAMIC_CORPS
        or any(d in comp_tokens_lower for d in EXPANDED_CORP_DESIGNATORS)
        or bool(re.search(r"\b(?:inc|llc|ltd|corp|corporation|technologies|technology|tech|tek|solutions|services|group|partners|holdings|labs|ventures|consulting|agency|capital|systems|analytics|logistics|cloud|digital|media|interactive|studios|infotech|ai)\b", t, re.IGNORECASE))
    )
    if not has_any_corp_marker and is_valid_person_name(t):
        return False

    return True


def is_valid_skill(text: Optional[str]) -> bool:
    """Validates whether a candidate string represents a legitimate professional skill."""
    if not text or not isinstance(text, str):
        return False
    t = text.strip()
    if len(t) < 2 or len(t) > 50:
        return False
    if is_noise_text(t) or is_valid_location(t):
        return False
    # Reject UI noise in skills sections
    if re.search(
        r"\b(?:show all|see all|endorse|endorsed|passed skill|assessment|quiz|recommendation|"
        r"view|learn more|click to|add skill|skills\b|top skills)\b",
        t,
        re.IGNORECASE,
    ):
        return False
    # Reject pure numbers or dates
    if re.match(r"^\d+$", t) or DATE_RANGE_PATTERN.search(t):
        return False
    return True


def is_noise_text(text: Optional[str]) -> bool:
    """Detects boilerplate navigation, UI buttons, social proof, and cookie banners."""
    if not text:
        return True
    t = text.strip().lower()
    if len(t) < 2:
        return True
    # Standalone social proof words or metric patterns (must not match inside valid company names like 'Business Connections Inc')
    standalone_noise = {"connections", "followers", "activity", "highlights", "interests", "pending", "open to"}
    if t in standalone_noise or re.search(r"^\d+\+?\s*(?:connections?|followers?)$", t):
        return True

    noise_phrases = [
        "see all", "view full profile", "sign in to view", "join now",
        "accept cookies", "privacy policy", "terms of service", "skip to main content",
        "keyboard shortcuts", "all rights reserved", "contact info",
        "followed by", "mutual connection", "mutual connections",
        "people also viewed", "more profiles for", "show all", "show more",
        "send message", "more actions",
        # Chrome / Browser UI noise
        "ask gemini", "more tools", "new tab", "bookmarks bar",
        "reading list", "side panel", "chrome web store", "customize chrome",
        "admin settings", "find people", "cast to",
        # System tray / taskbar
        "ultraviewer", "teamviewer", "anydesk", "task manager",
    ]
    return any(p in t for p in noise_phrases)


def is_valid_person_name(text: Optional[str]) -> bool:
    """
    Strict Semantic Person Name Validation.
    Validates if a text string is a genuine individual candidate name.
    Rejects:
    - Job Titles ("Facilities Coordinator", "Contract Mid-level", "Senior Engineer")
    - Corporate / Vendor entities ("Cloud Destinations LLC", "InnovaWorkforce Inc", "Fastnet Staffing")
    - UI / Browser / Document artifacts ("All Bookmarks", "Full Job Description", "Business Management Spreadsheets")
    - Text with special symbols ("Qlick Ap*y") or numbers
    - Connection degrees ('· 1st', '2nd'), locations, pronouns, and actions.
    Requires 2 to 4 properly capitalized human name parts.
    """
    if not text or not isinstance(text, str):
        return False
    t = text.strip()
    # Strip pronouns and connection degree badges first
    t = re.sub(r"\s*[·•\u00B7\u2022\u2219\u25E6\u2013\u2014|]+\s*(?:1st|2nd|3rd(?:\+)?).*$", "", t, flags=re.IGNORECASE).strip()
    t = re.sub(r"\s*[\(\[]?\b(?:she/her|he/him|they/them|she/they|he/they)\b[\)\]]?", "", t, flags=re.IGNORECASE).strip()
    t = re.sub(r"\s+\b(?:verified|premium|top\s+voice)\b.*$", "", t, flags=re.IGNORECASE).strip()
    t = re.sub(r"^\d+(?:st|nd|rd|th)\s*", "", t, flags=re.IGNORECASE).strip()
    if len(t) < 3 or len(t) > 40:
        return False
    if is_noise_text(t) or is_valid_location(t) or extract_connection_degree(t):
        return False
    if UI_ACTIONS.match(t) or re.search(r"^[·•\u00B7\u2022\u2219\u25E6\u2013\u2014|]", t):
        return False

    # A person name must ONLY contain alphabetic characters, spaces, hyphens, apostrophes, and period
    if any(not (c.isalpha() or c.isspace() or c in "-'.") for c in t):
        return False

    # Reject status symbols, checkmarks, emojis
    if any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in t):
        return False

    # Reject truncated strings ending with dots or ellipses e.g. "54 Ri Ht...", "John..."
    # BUT allow single-letter abbreviated last initials like "Brandon R.", "Shannon S.", "Sarah T."
    if ".." in t:
        return False
    if t.endswith("."):
        # Allow pattern: "Firstname X." where X is a single uppercase letter (abbreviated last initial)
        if not re.match(r"^[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+(?:\s+[A-Za-z\u00C0-\u024F][a-z\u00C0-\u024F-]*)*\s+[A-Z]\.$", t):
            return False
        # Strip trailing period for subsequent validation steps
        t = t[:-1].strip()

    t_lower = t.lower()

    # Reject browser chrome noise and candidate qualification / checklist terms
    if t_lower in BROWSER_CHROME_NOISE or t_lower in QUALIFICATION_AND_REQUIREMENT_WORDS:
        return False

    # A person name CANNOT be a job title!
    if is_plausible_title(t):
        return False

    # A person name CANNOT be a Section Header, Workplace Type, Tech Skill, Department/Industry, or UI Action/Badge!
    if t_lower in SECTION_HEADERS or t_lower in WORKPLACE_TYPES_SET or t_lower in COMMON_TECH_SKILLS:
        return False
    if t_lower in DEPARTMENTS_AND_INDUSTRIES or t_lower in UI_BADGES_AND_ACTIONS:
        return False
    if is_plausible_school(t) or is_plausible_degree(t):
        return False
    if t_lower in KNOWN_STANDALONE_CORPS:
        return False

    # A person name CANNOT contain explicit corporate suffixes, business designations or markers!
    if any(re.search(rf"\b{re.escape(d)}\b", t, re.IGNORECASE) for d in EXPANDED_CORP_DESIGNATORS):
        return False

    # Reject email greetings, email sign-offs, email action verbs, and web navigation prefixes
    EMAIL_GREETING_PREFIXES = (
        "hi ", "hello ", "dear ", "hey ", "greetings ", "good morning ", "good afternoon ", "good evening "
    )
    EMAIL_SIGNOFF_PREFIXES = (
        "thanks ", "thank you", "regards ", "best regards", "warm regards", "kind regards",
        "with regards", "sincerely", "cheers", "yours truly", "respectfully"
    )
    UI_ACTION_PREFIXES = (
        "the ", "review ", "delete ", "archive ", "sent ", "flagged ", "unread ", "mark as ", "mark all ",
        "reply ", "forward ", "subject ", "re: ", "fw: ", "fwd: ", "date added", "job type",
        "distance from", "directions to", "web results", "search results", "tell me "
    )
    if (
        t_lower.startswith(EMAIL_GREETING_PREFIXES)
        or t_lower.startswith(EMAIL_SIGNOFF_PREFIXES)
        or t_lower.startswith(UI_ACTION_PREFIXES)
    ):
        return False

    if any(t_lower == p or t_lower.startswith(p + " ") or t_lower.endswith(" " + p) for p in [
        "thanks & regards", "thanks and regards", "delete archive", "sent items", "this week flagged",
        "date added", "web results", "distance from", "tell me what you want to do"
    ]):
        return False

    # Reject names that end in corporate / agency designations (e.g. "Daley Ard Associates", "The Davis Companies")
    if any(t_lower.endswith(" " + d) for d in [
        "associates", "associated", "partners", "partner", "group", "holdings",
        "solutions", "consulting", "enterprises", "llc", "inc", "corp", "agency",
        "network", "networks", "systems", "ventures", "capital", "companies", "company",
        "college", "university", "queue", "tech", "tek", "labs", "inspirations",
        "innovations", "dynamics", "logistics", "cloud", "digital", "media", "ai",
        "studios", "interactive", "infotech"
    ]):
        return False

    words = t.split()
    # Filter for alphabetic words (allowing standard hyphens, apostrophes, and Latin Extended accented characters)
    clean_words = [re.sub(r"[^a-zA-Z\u00C0-\u024F\'-]", "", w) for w in words]
    clean_words = [w for w in clean_words if w and any(c.isalpha() for c in w)]
    NAME_PARTICLES = {"van", "de", "da", "von", "del", "di", "la", "le", "el", "al", "bin", "ibn", "du", "der", "los", "las", "dos", "das"}
    has_particle = any(w.lower() in NAME_PARTICLES for w in clean_words[1:-1])
    max_words = 5 if has_particle else 4
    if len(clean_words) < 2 or len(clean_words) > max_words:
        return False

    # Reject strings where all words are identical (e.g. "New New", "Click Click")
    if all(w.lower() == clean_words[0].lower() for w in clean_words):
        return False

    # Allow single-letter middle initials in 3- or 4-word names (e.g. "John F. Kennedy", "David A. Sinclair")
    # or trailing surname initial (e.g. "Santhosh R", "Ritik S", "John D")
    for idx, w in enumerate(clean_words):
        if len(w) < 2:
            if len(clean_words) >= 3 and 0 < idx < len(clean_words) - 1 and w.isupper():
                continue
            if len(clean_words) >= 2 and idx == len(clean_words) - 1 and w.isupper() and len(clean_words[0]) >= 3:
                continue
            return False

    # Reject if all words are 2-letter fragments (e.g. "Ri Ht" -> OCR truncation)
    # Real names must have at least one name component with length >= 3
    if all(len(w) <= 2 for w in clean_words):
        return False

    # Reject any string containing unicode replacement character or unprintable chars
    if "\ufffd" in t or "\\ufffd" in t or "\uFFFD" in t:
        return False

    # Every name token with length >= 3 must contain at least one vowel (rejects consonant-only OCR noise e.g. 'Svh', 'Trk')
    VOWEL_CHECK_REGEX = re.compile(r"[aeiouyAEIOUY\u00C0-\u00C6\u00C8-\u00CF\u00D2-\u00D6\u00D9-\u00DC\u00E0-\u00E6\u00E8-\u00EF\u00F2-\u00F6\u00F9-\u00FC]")
    if any(len(w) >= 3 and not VOWEL_CHECK_REGEX.search(w) for w in clean_words):
        return False

    # Every word must be a valid human name token: Capital letter followed by lowercase letters
    # Accepts: John, Mary-Jane, O'Connor, McDonald, de, van, da, von
    # Also supports uniform ALL-CAPS names (common in resumes/ATS: e.g. "JOHN SMITH")
    is_uniform_all_caps = all(w.isupper() for w in clean_words)

    for idx, w in enumerate(clean_words):
        # Allow lowercase particles when not first or last word
        if w.lower() in NAME_PARTICLES and 0 < idx < len(clean_words) - 1:
            continue
        if not is_uniform_all_caps and not w[0].isupper():
            return False
        # Reject ALL-CAPS words mixed into normal-case names that look like acronyms or UI labels (e.g. 'LLC', 'INC', 'D365', 'MDG')
        # Exception: Surname in all-caps as last word (common in European / resume formats e.g. "John SMITH")
        if not is_uniform_all_caps and len(w) > 2 and w.isupper():
            is_surname_caps = (
                idx == len(clean_words) - 1
                and len(clean_words) >= 2
                and clean_words[0][0].isupper()
                and not any(d in w.lower() for d in EXPANDED_CORP_DESIGNATORS)
            )
            if not is_surname_caps:
                return False
        # Reject internal uppercase letters that represent OCR glitches (e.g. 'SaO', 'MEkan', 'JaIl', 'LiKe')
        # Allowed exceptions: McDonald, McCarthy, O'Connor, FitzGerald
        if not is_uniform_all_caps and not w.isupper():
            rest = w[1:]
            if any(c.isupper() for c in rest):
                # Check if valid prefix (Mc, Mac, O', Fitz) or standard hyphenated name
                is_valid_prefix = bool(re.match(r"^(?:Mc[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|Mac[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|O'[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|De[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|Di[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|Du[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|Fitz[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|Van[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|Von[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|Le[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|La[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+|[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+-[A-Z\u00C0-\u024F][a-z\u00C0-\u024F]+)$", w))
                if not is_valid_prefix:
                    return False

    # Check for non-name title/role/section/system/document words
    lower_words = [w.lower() for w in clean_words]
    blacklisted = {
        # Email Greetings & Sign-offs
        "hi", "hello", "dear", "hey", "greetings", "thanks", "regards",
        "sincerely", "cheers", "thank",
        # Email & Outlook UI Elements
        "delete", "archive", "deleted", "archived", "sent", "items", "flagged", "unread", "read",
        "subject", "drafts", "trash", "junk", "folder", "folders", "categories", "category",
        "reply", "forward", "respond", "cc", "bcc", "attachment", "attachments",
        # Web Search, Maps & Navigation Artifacts
        "distance", "directions", "transit", "subway", "walk", "miles", "km",
        "maps", "map", "route", "routes",
        # Job Board Sorting & Column Controls
        "added", "posted", "urgently", "estimate", "estimated",
        # Navigation & UI
        "experience", "education", "skills", "about", "activity", "interests",
        "recommendations", "people", "results", "search", "connections", "followers",
        "director", "recruiter", "manager", "engineer", "sourcer", "specialist",
        "consultant", "analyst", "current", "previous", "view", "contact",
        "university", "college", "institute", "school", "company", "group", "team",
        "inbox", "mail", "gmail", "outlook", "gemini", "chatgpt", "claude", "copilot",
        "chat", "assistant", "jobs", "apply", "feed", "home", "notifications",
        "network", "windows", "tab", "chrome", "firefox", "edge", "safari",
        "microsoft", "teams", "slack", "skype", "webex", "zoom", "technovion",
        "scout", "demand", "lawyers", "lawyer", "legal",
        "post", "posts", "quick", "easy", "prompt", "top", "united", "states",
        "history", "conversation", "conversations", "profile", "profiles",
        "message", "messages", "filter", "filters", "dialog", "session", "menu",
        # Quantitative / Job posting / Adjectives / Agencies
        "minimum", "maximum", "salary", "hourly", "rate", "rates", "contract",
        "total", "average", "standard", "background", "check", "clearance",
        "client", "vendor", "partner", "partners", "overview", "description",
        "associates", "associated",
        # Web / Browser & Document Noise
        "bookmarks", "all", "description", "spreadsheets", "management", "contract",
        "mid-level", "senior", "junior", "full", "part-time", "temporary", "remote",
        "hybrid", "on-site", "overview", "hiring", "job", "career", "careers",
        "talent", "staffing", "recruitment", "employee", "employees", "software",
        "international", "business", "development", "lead", "services", "solutions",
        "destinations", "workforce", "work", "worker", "employment", "document",
        "spreadsheet", "file", "download", "summary", "workflow", "data", "report",
        "candidate", "candidates", "applicant", "applicants", "resume", "cv",
        "open", "closed", "level", "hourly", "salary", "annually", "rate",
        "click", "skip", "badge", "icon", "logo", "search", "google", "meet",
        "tools", "tool", "admin", "settings", "setting", "app", "apps", "more",
        "desktop", "find", "spark", "planet", "seasoned", "tv", "options", "option",
        "device", "devices", "help", "support", "sign", "login", "logout", "portal",
        "zoominfo", "lite", "export", "reveal", "suggest", "homepage",
        "reason", "active", "window", "active window", "overview", "candidate card",
        # Executive role acronyms & tokens
        "cto", "ceo", "cfo", "coo", "cio", "cmo", "cpo", "cro", "vp", "svp", "evp", "hr",
        "myridius",
        # Departments, Disciplines & Corporate Nouns
        "human", "resources", "information", "technology", "acquisition", "operations",
        "quality", "assurance", "tech", "tek", "inspirations", "innovations", "dynamics",
        "logistics", "cloud", "digital", "media", "interactive", "studios", "pharma",
        "biotech", "healthcare", "systems", "solutions", "services", "consultancy",
        # Candidate Qualifications, Criteria, and Badges
        "driver", "drivers", "license", "licenses", "travel", "traveling", "clearance",
        "citizen", "citizenship", "relocation", "relocate", "authorization", "authorized",
        "sponsorship", "passport", "permanent", "resident", "screening", "screen",
        "vaccine", "vaccinated", "notice", "period", "shift", "shifts", "weekend",
        "weekends", "weekday", "weekdays", "bilingual", "multilingual", "transportation",
        "vehicle", "commute", "overtime", "eligibility", "eligible", "requirements",
        "requirement", "qualifications", "qualification",
        # Office Ribbon & System Action Noise
        "format", "painter", "aloud", "reader", "oasis",
    }
    if any(w in blacklisted for w in lower_words) or any(w in NON_PERSON_NAME_KEYWORDS for w in lower_words):
        return False
    # Reject strings containing job search / listing / requirement phrases
    if re.search(r"\b(?:jobs? in|jobs? near|now hiring|job openings?|vacancies|job details|careers?)\b", t_lower):
        return False
    if any(w in QUALIFICATION_AND_REQUIREMENT_WORDS for w in lower_words):
        return False
    if any(w in BROWSER_CHROME_NOISE for w in lower_words):
        return False
    if any(w in EXPANDED_CORP_DESIGNATORS for w in lower_words if len(w) > 1):
        return False
    if all(w in COMMON_TECH_SKILLS for w in lower_words):
        return False
    if any(w in COMMON_TECH_SKILLS and w not in TECH_SKILLS_AMBIGUOUS_WITH_HUMAN_NAMES for w in lower_words if len(w) > 1):
        return False
    if "reason:" in t.lower() or "active window" in t.lower() or "overview" in t.lower():
        return False
    return True


VALID_EMAIL_TLDS = {
    "com", "org", "net", "edu", "gov", "mil", "int",
    "co", "io", "ai", "in", "us", "uk", "ca", "de", "fr", "au",
    "dev", "tech", "xyz", "app", "me", "info", "biz", "eu", "ch",
    "nl", "se", "no", "es", "it", "br", "mx", "jp", "cn", "sg",
    "nz", "ie", "za", "cloud", "agency", "global", "solutions",
    "consulting", "careers", "group", "team", "network", "digital",
    "pro", "online", "site", "live", "world",
    # Modern gTLDs commonly used by businesses
    "design", "health", "security", "software", "engineer", "ventures",
    "systems", "services", "company", "studio", "media", "center",
    "email", "work", "jobs", "business", "finance", "legal", "marketing",
    "management", "partners", "expert", "academy", "education", "space",
    "science", "technology", "capital", "energy", "social", "care",
    # Country-code extensions
    "co.uk", "co.in", "co.jp", "co.kr", "co.za", "co.nz", "co.id",
    "com.au", "com.br", "com.mx", "com.cn", "com.sg", "com.tw",
    "ac.in", "ac.uk", "ac.jp", "edu.au", "org.uk", "org.in",
    "ru", "kr", "tw", "id", "ph", "th", "vn", "pk", "bd", "lk",
    "at", "be", "dk", "fi", "gr", "hu", "pt", "ro", "cz", "pl", "sk",
    "hr", "bg", "lt", "lv", "ee", "si", "rs", "ua", "il", "ae",
    "sa", "qa", "kw", "om", "bh", "eg", "ng", "ke", "gh", "tz",
    "cl", "co.co", "pe", "ar", "uy", "ec",
}

DISALLOWED_OCR_EMAIL_TLDS = {
    "corn", "can", "ccyn", "eom", "carn", "corr", "coin", "comr",
    "cyn", "con", "corm", "cam", "coom", "vom", "xom"
}


def is_valid_email(email: Optional[str]) -> bool:
    """
    Validates whether an email string is structurally sound and has a legitimate TLD.
    Rejects OCR-garbled emails ending in .corn, .can, .ccyn, .eom, etc.
    """
    if not email or not isinstance(email, str):
        return False
    e = email.strip().lower()
    if len(e) < 6 or len(e) > 100:
        return False
    if not EMAIL_REGEX.match(e):
        return False
    if any(c in e for c in [" ", "\ufffd", "\uFFFD"]):
        return False

    parts = e.split("@")
    if len(parts) != 2:
        return False
    local, domain = parts
    if len(local) < 1 or len(domain) < 3:
        return False

    # Domain must contain at least one dot
    if "." not in domain:
        return False

    tld = domain.split(".")[-1].strip().lower()
    if tld in DISALLOWED_OCR_EMAIL_TLDS:
        return False
    # Support compound TLDs (e.g. co.uk, com.au, ac.in) by checking both single and compound forms
    domain_parts = domain.split(".")
    compound_tld = ".".join(domain_parts[-2:]) if len(domain_parts) >= 3 else ""
    if tld not in VALID_EMAIL_TLDS and compound_tld not in VALID_EMAIL_TLDS:
        return False

    # Domain name before TLD must be at least 2 chars
    domain_name = domain.split(".")[-2]
    if len(domain_name) < 2:
        return False

    # Reject OCR chopped emails on major public webmail providers
    # e.g. 'a05@gmail.com' (Gmail requires minimum 6 characters in username)
    if domain in ("gmail.com", "googlemail.com") and len(local) < 6:
        return False
    if domain in ("yahoo.com", "ymail.com", "rocketmail.com") and len(local) < 4:
        return False
    if domain in ("outlook.com", "hotmail.com", "live.com", "msn.com") and len(local) < 5:
        return False

    return True


EMAIL_REGEX = re.compile(r"\b[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+\b")
PHONE_REGEX = re.compile(r"(?:\+\d{1,3}[-.\s]?)?\(?[2-9]\d{2}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\+\d{10,14}|\b[2-9]\d{9}\b")


def clean_person_name(text: Optional[str]) -> Optional[str]:
    """
    Strips notification badges (54 |, (54)), degree badges (• 2nd, · 1st), pronouns,
    honorifics (Dr., Mr.), bullets, and validates clean candidate name.
    Example: '54 | Ritik Sharma' -> 'Ritik Sharma'
    Example: '(54) Mariam Nguyen • 2nd' -> 'Mariam Nguyen'
    """
    if not text:
        return None
    raw_str = text.strip()
    # Immediate rejection of key-value / label pairs with colons or truncated strings with ellipses
    if ":" in raw_str or ".." in raw_str or raw_str.endswith("..."):
        return None
    # Immediate rejection if string contains status checkmarks, checkboxes, crosses, or emojis
    if any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in raw_str):
        return None
    raw_lower = raw_str.lower()
    if raw_lower in BROWSER_CHROME_NOISE or raw_lower in QUALIFICATION_AND_REQUIREMENT_WORDS:
        return None
    if re.search(r"\b(?:jobs? in|jobs? near|now hiring|job openings?|vacancies|job details|careers?)\b", raw_lower):
        return None

    t = raw_str
    # Strip leading notification numbers or badges e.g. "54 | ", "(54) ", "[12] "
    t = re.sub(r"^(?:[\(\[]\d+\+?[\)\]]\s*[|•·–—\-:]?\s*|\d+\s*[|•·–—\-:]\s*)+", "", t).strip()
    # Strip mashed leading connection numbers (e.g. "3RdJohn" -> "John", "2ndMary" -> "Mary")
    t = re.sub(r"^\d+(?:st|nd|rd|th)\s*([A-Za-z])", lambda m: m.group(1).upper(), t, flags=re.IGNORECASE).strip()
    t = re.sub(r"^\d+(?:st|nd|rd|th)\s*", "", t, flags=re.IGNORECASE).strip()
    t = re.sub(r"\b\d+(?:st|nd|rd|th)\s*([A-Za-z])", lambda m: m.group(1).upper(), t, flags=re.IGNORECASE).strip()
    # Strip degree suffixes: • 2nd, · 1st, 3rd, etc.
    t = re.sub(r"\s*[·•\u00B7\u2022\u2219\u25E6\u2013\u2014|]+\s*(?:1st|2nd|3rd(?:\+)?).*$", "", t, flags=re.IGNORECASE).strip()
    # Strip trailing platform badges (e.g. "Verified", "Premium", "Top Voice")
    t = re.sub(r"\s+\b(?:verified|premium|top\s+voice)\b.*$", "", t, flags=re.IGNORECASE).strip()
    # Strip pronouns in parens/brackets/free: (she/her), [she/her], (he/him), etc.
    t = re.sub(r"\s*[\(\[]?\b(?:she/her|he/him|they/them|she/they|he/they)\b[\)\]]?", "", t, flags=re.IGNORECASE).strip()
    # Strip honorific prefixes (Dr., Mr., Ms., Mrs., Prof.)
    t = re.sub(r"^(?:Dr|Mr|Ms|Mrs|Prof)\.?\s+", "", t, flags=re.IGNORECASE).strip()
    # Strip trailing badges / dots / icons
    t = re.sub(r"[·•\u00B7\u2022\u2219\u25E6\u2013\u2014|]+.*$", "", t).strip()
    # Strip platform name suffixes e.g. " - Apollo", " | LinkedIn", " - SimplyHired"
    t = re.sub(r"\s*[-–—|]\s*(?:Apollo|LinkedIn|ZoomInfo|SimplyHired|ZipRecruiter|Indeed|Glassdoor|Jobright).*$", "", t, flags=re.IGNORECASE).strip()
    # Strip generational / name suffixes e.g. ", Jr.", " Jr.", ", Sr.", " III", " II", " IV"
    t = re.sub(r"(?:,\s*(?:Jr|Sr|III|IV|II)\.?|\s+(?:Jr|Sr|III|IV|II)\.?)$", "", t, flags=re.IGNORECASE).strip()
    # Strip parenthetical qualifiers: maiden names "(Besler)", LinkedIn badges "(LION)", "(MBA)", etc.
    t = re.sub(r"\s*\([^)]+\)\s*$", "", t).strip()
    # Strip professional post-nominal credentials appended to names with commas.
    # e.g. "Kate Threewitts, SPHR, SHRM-SCP" → "Kate Threewitts"
    # e.g. "Megan Alford, PRC, CIR, CMVR" → "Megan Alford"
    # e.g. "Jennifer Eversole, CPA, CISSP" → "Jennifer Eversole"
    # Pattern: comma followed by 2-10 uppercase letters/numbers/hyphens (credential abbreviations)
    t = re.sub(r"(?:,\s*[A-Z][A-Za-z0-9\-\.]{0,9})+\s*$", "", t).strip()
    # Trailing badge strip again after other strips
    t = re.sub(r"\s+\b(?:verified|premium|top\s+voice)\b.*$", "", t, flags=re.IGNORECASE).strip()
    # Strip trailing period from abbreviated last initial (e.g. "Brandon R." → "Brandon R")
    t = re.sub(r"\b([A-Z])\.\s*$", r"\1", t).strip()
    t = t.strip(" \t\n\r'\"`•·-–—|")
    post_words = [re.sub(r"[^a-zA-Z]", "", w).lower() for w in t.split()]
    if any(w in NON_PERSON_NAME_KEYWORDS for w in post_words if w):
        return None
    return t if is_valid_person_name(t) else None


def classify_semantic_entity(text: Optional[str]) -> Dict[str, Any]:
    """
    Authoritative, high-precision semantic entity discriminator.
    Unambiguously classifies candidate strings into mutually exclusive types:
      - 'PERSON': Individual human name (e.g., 'Abhishek Jadon', 'Mohit Tiwari', 'John Smith')
      - 'COMPANY': Corporate entity / employer (e.g., 'Tek Inspirations', 'Kochar Tech', 'Google', 'Acme Corp')
      - 'JOB_TITLE': Professional role / headline (e.g., 'Senior Software Engineer', 'Recruiting Manager')
      - 'LOCATION': Geographic location (e.g., 'San Francisco, CA', 'Bengaluru, Karnataka')
      - 'EDUCATION': School, college, university, or degree (e.g., 'Stanford University', 'B.S. Computer Science')
      - 'SKILL': Technical/domain skill (e.g., 'Python', 'Java', 'Docker', 'Kubernetes')
      - 'WORKPLACE_TYPE': Employment/work arrangement (e.g., 'Full-time', 'Contract', 'Hybrid', 'Remote')
      - 'SECTION_HEADER': Resume/profile section title (e.g., 'Experience', 'About', 'Skills', 'Education')
      - 'DEPARTMENT_OR_INDUSTRY': Business function or sector (e.g., 'Human Resources', 'Information Technology')
      - 'UI_NOISE': Action button, badge, metric, or navigation artifact (e.g., 'Open to work', 'Save to PDF', 'Connect')
      - 'UNKNOWN': Ambiguous or unclassified text
    """
    if not text or not isinstance(text, str):
        return {"entity_type": "UNKNOWN", "confidence": 0.0, "details": "Empty input"}

    t = text.strip()
    if not t:
        return {"entity_type": "UNKNOWN", "confidence": 0.0, "details": "Whitespace only"}

    t_lower = t.lower()

    # 0. Checkmarks, Checkbox status glyphs or qualification elements
    if any(c in CHECKMARK_AND_STATUS_SYMBOLS for c in t) or t_lower in QUALIFICATION_AND_REQUIREMENT_WORDS:
        return {"entity_type": "UI_NOISE", "confidence": 0.99, "details": "Candidate qualification, requirement, or checkbox badge"}

    # 0b. Browser Chrome / Bookmarks / System UI Noise
    if t_lower in BROWSER_CHROME_NOISE or re.match(r"^(?:all|every|other|another|any)\s+(?:bookmarks?|tabs?|windows?|files?|profiles?|candidates?|pages?|apps?|tools?|items?|results?|shortcuts?|folders?)$", t_lower):
        return {"entity_type": "UI_NOISE", "confidence": 0.99, "details": "Browser chrome, bookmark bar, or system UI navigation artifact"}

    # 1. Section Headers (Universal invariants: 'Overview', 'Experience', 'About', etc.)
    if t_lower in SECTION_HEADERS:
        return {"entity_type": "SECTION_HEADER", "confidence": 0.99, "details": "Resume or profile section header"}

    # 2. Workplace / Employment Types (Universal invariants: 'Full-time', 'Contract', etc.)
    if t_lower in WORKPLACE_TYPES_SET:
        return {"entity_type": "WORKPLACE_TYPE", "confidence": 0.99, "details": "Employment or workplace arrangement"}

    # 3. Dynamic Runtime Learned Entities (Learned by Fleet AI Teacher without restart)
    if t_lower in DYNAMIC_CORPS:
        return {"entity_type": "COMPANY", "confidence": 0.99, "source": "DYNAMIC_CLOUD_LEARNED", "details": "Dynamically learned corporate entity (Fleet AI Teacher)"}
    if t_lower in DYNAMIC_NOISE:
        return {"entity_type": "UI_NOISE", "confidence": 0.99, "source": "DYNAMIC_CLOUD_LEARNED", "details": "Dynamically learned UI noise (Fleet AI Teacher)"}
    if t_lower in DYNAMIC_SKILLS:
        return {"entity_type": "SKILL", "confidence": 0.99, "source": "DYNAMIC_CLOUD_LEARNED", "details": "Dynamically learned technical skill (Fleet AI Teacher)"}
    if t_lower in DYNAMIC_TITLES:
        return {"entity_type": "JOB_TITLE", "confidence": 0.99, "source": "DYNAMIC_CLOUD_LEARNED", "details": "Dynamically learned job title (Fleet AI Teacher)"}
    if t_lower in DYNAMIC_PERSONS:
        return {"entity_type": "PERSON", "confidence": 0.99, "source": "DYNAMIC_CLOUD_LEARNED", "details": "Dynamically learned candidate name (Fleet AI Teacher)"}

    # 3. UI Noise / Action Buttons / Social Badges / Metrics / Pronouns
    if (
        UI_ACTIONS.match(t)
        or PRONOUNS.match(t)
        or METRICS.search(t)
        or t_lower in UI_BADGES_AND_ACTIONS
        or is_noise_text(t)
        or re.match(r"^[·•\s]*\d*(?:st|nd|rd|th)?(?:\s*degree)?$", t, re.IGNORECASE)
    ):
        return {"entity_type": "UI_NOISE", "confidence": 0.99, "details": "UI button, badge, action, or social metric"}

    # 4. Past Employer References (e.g. 'Ex-Google', 'Former VP at Meta')
    if PAST_EMPLOYER_PREFIXES.search(t):
        return {"entity_type": "UI_NOISE", "confidence": 0.98, "details": "Past employer reference, not a current corporate entity"}

    # 5. Career Availability & Transition Statuses (e.g. 'Open to opportunities', 'Available for hire')
    if CAREER_STATUS_PATTERN.search(t):
        return {"entity_type": "UI_NOISE", "confidence": 0.99, "details": "Career availability or transition status"}

    # 5b. Imperative UI Action Verb + Noun Phrases (e.g. "Find companies", "Search people", "View all candidates")
    if re.match(
        r"^(?:find|search|browse|explore|filter|view|see|show|get|add|save|export|reveal|suggest|import|manage|create|edit|remove|delete|download|upload|sort|select|request|send|copy|paste|join|leave|open|close|track|monitor|compare|match|assign|update|refresh|clear|reset|apply|submit|try|start|discover|access)\s+"
        r"(?:(?:all|my|the|new|more|your|our|recent|available|other|these|those|some|any|every)\s+)?"
        r"(?:companies|company|people|persons?|jobs?|leads?|profiles?|candidates?|contacts?|connections?|members?|teams?|projects?|accounts?|lists?|groups?|results?|emails?|numbers?|data|records?|reports?|sources?|industries?|skills?|roles?|titles?|searches?|filters?|alerts?|notes?|tags?|files?|documents?|folders?|templates?|tasks?|bookmarks?|tabs?|windows?|pages?|shortcuts?|items?|tools?|apps?)\b",
        t_lower,
    ):
        return {"entity_type": "UI_NOISE", "confidence": 0.99, "details": "Imperative UI action verb + noun phrase (e.g. 'Find companies')"}

    # 6. UI Action Phrases, Buttons & Platform Actions (e.g. 'Show credential', 'Provide services', 'Send InMail')
    if UI_ACTION_PHRASES.search(t):
        return {"entity_type": "UI_NOISE", "confidence": 0.99, "details": "UI button, badge, or platform action"}

    # 7. Languages & Language Proficiency Levels (e.g. 'English', 'Full professional proficiency')
    if LANGUAGE_PROFICIENCY_PATTERN.search(t) or t_lower in STANDALONE_LANGUAGES:
        return {"entity_type": "UI_NOISE", "confidence": 0.95, "details": "Spoken language or proficiency descriptor"}

    # 8. Prominent Standalone Corporate Brands (AWS, Figma, Google, Microsoft, Docker, etc.)
    if t_lower in KNOWN_STANDALONE_CORPS and is_valid_company_name(t):
        return {"entity_type": "COMPANY", "confidence": 0.99, "details": "Prominent standalone corporate brand"}

    # 9. Education: Academic Degrees or Educational Institutions
    if is_plausible_degree(t):
        return {"entity_type": "EDUCATION", "confidence": 0.95, "details": "Academic degree or field of study"}

    if CERTIFICATION_AND_HONORS_PATTERN.search(t):
        return {"entity_type": "EDUCATION", "confidence": 0.95, "details": "Certification, credential, or academic honor"}

    tokens = [re.sub(r"[^a-zA-Z0-9]", "", tok).lower() for tok in t.split() if tok]
    has_commercial_biz_marker = (
        any(tok in COMMERCIAL_LEGAL_AND_BIZ_MARKERS for tok in tokens)
        or bool(re.search(r"\b(?:inc|llc|ltd|corp|corporation|group|partners|associates|holdings|ventures|consulting|consultancy|advisors|advisers|capital|solutions|services|staffing)\b", t, re.IGNORECASE))
    )
    if is_plausible_school(t) and not has_commercial_biz_marker and t_lower not in KNOWN_STANDALONE_CORPS:
        return {"entity_type": "EDUCATION", "confidence": 0.95, "details": "School, college, or university"}

    # 10. Taglines, Mission Slogans & Participle Phrases (e.g. 'Helping startups scale', 'Building AI systems')
    if SLOGAN_VERB_PATTERN.search(t):
        return {"entity_type": "UI_NOISE", "confidence": 0.95, "details": "Personal tagline, mission statement, or bio snippet"}

    # 11. Companies with Explicit Commercial Markers (e.g. 'Cambridge Advisors', 'Tek Inspirations', 'Kochar Tech')
    has_explicit_commercial_marker = (
        has_commercial_biz_marker
        or any(tok in COMMERCIAL_CORP_DESIGNATORS for tok in tokens)
        or bool(re.search(r"\b(?:inc|llc|ltd|corp|corporation|technologies|technology|tech|tek|solutions|services|group|partners|associates|holdings|labs|ventures|consulting|consultancy|agency|capital|systems|analytics|logistics|cloud|digital|media|interactive|studios|infotech|advisors|advisers)\b", t, re.IGNORECASE))
    )
    if has_explicit_commercial_marker and is_valid_company_name(t):
        return {"entity_type": "COMPANY", "confidence": 0.95, "details": "Corporate entity with verified business marker"}

    # 12. Business Departments and Industries
    if t_lower in DEPARTMENTS_AND_INDUSTRIES:
        return {"entity_type": "DEPARTMENT_OR_INDUSTRY", "confidence": 0.95, "details": "Department, business function, or industry sector"}

    # 13. Technical Skills, Tech Domains & Skill Combinations (e.g. 'Python', 'React & TypeScript', 'Design Systems')
    if t_lower in COMMON_TECH_SKILLS or t_lower in TECH_DOMAINS_SET or is_tech_skill_combination(t):
        return {"entity_type": "SKILL", "confidence": 0.95, "details": "Technical skill, tool, or framework"}

    # 14. Geographic Locations
    if is_valid_location(t):
        return {"entity_type": "LOCATION", "confidence": 0.95, "details": "Geographic location or postal code"}

    # 15. Professional Job Titles
    has_comp_suffix = bool(re.search(r"\b(?:inc|llc|ltd|corp|corporation|technologies|group|partners|holdings|labs|studio|ventures|consulting|agency|capital|systems|staffing|recruitment|recruiting|resourcing|executive|collective|works)\b", t, re.IGNORECASE))
    if not has_comp_suffix and is_plausible_title(t):
        return {"entity_type": "JOB_TITLE", "confidence": 0.92, "details": "Professional job title"}

    # 16. Company vs Person Arbitration
    if is_valid_person_name(t):
        return {"entity_type": "PERSON", "confidence": 0.95, "details": "Verified human person name"}

    if is_valid_company_name(t):
        if has_explicit_commercial_marker or t_lower in KNOWN_STANDALONE_CORPS or t_lower in DYNAMIC_CORPS:
            return {"entity_type": "COMPANY", "confidence": 0.95, "details": "Verified corporate entity with commercial marker"}
        return {"entity_type": "COMPANY", "confidence": 0.50, "details": "Plausible unverified company name"}

    if is_valid_skill(t):
        return {"entity_type": "SKILL", "confidence": 0.70, "details": "Plausible professional skill"}

    return {"entity_type": "UNKNOWN", "confidence": 0.0, "details": "Unclassified text"}

# ==============================================================================
# GEOGRAPHIC CLASSIFICATION PATTERNS (for Desktop Scout geo enforcement)
# ==============================================================================

# US States (lowercase, full names)
NA_STATES_SET = frozenset({
    "alabama", "alaska", "arizona", "arkansas", "california", "colorado",
    "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho",
    "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana",
    "maine", "maryland", "massachusetts", "michigan", "minnesota",
    "mississippi", "missouri", "montana", "nebraska", "nevada",
    "new hampshire", "new jersey", "new mexico", "new york",
    "north carolina", "north dakota", "ohio", "oklahoma", "oregon",
    "pennsylvania", "rhode island", "south carolina", "south dakota",
    "tennessee", "texas", "utah", "vermont", "virginia", "washington",
    "west virginia", "wisconsin", "wyoming", "district of columbia",
})

# Canadian provinces
CA_PROVINCES_SET = frozenset({
    "ontario", "quebec", "british columbia", "alberta", "manitoba",
    "saskatchewan", "nova scotia", "new brunswick", "prince edward island",
    "newfoundland", "northwest territories", "yukon", "nunavut",
})

# Major NA cities
NA_CITIES_SET = frozenset({
    "new york", "los angeles", "chicago", "houston", "phoenix", "philadelphia",
    "san antonio", "san diego", "dallas", "san jose", "austin", "san francisco",
    "seattle", "denver", "washington", "nashville", "boston", "portland",
    "las vegas", "miami", "atlanta", "minneapolis", "tampa", "detroit",
    "toronto", "vancouver", "montreal", "calgary", "ottawa",
})

# UK regions and cities
UK_REGIONS_SET = frozenset({
    "england", "scotland", "wales", "northern ireland",
    "london", "manchester", "birmingham", "leeds", "glasgow",
    "liverpool", "bristol", "edinburgh", "cardiff", "belfast",
    "newcastle", "nottingham", "cambridge", "oxford", "brighton",
})

# South American countries and cities
SA_COUNTRIES_SET = frozenset({
    "brazil", "brasil", "argentina", "colombia", "peru", "chile",
    "venezuela", "ecuador", "bolivia", "paraguay", "uruguay",
})
SA_CITIES_SET = frozenset({
    "são paulo", "sao paulo", "rio de janeiro", "buenos aires",
    "bogotá", "bogota", "lima", "santiago", "caracas", "quito",
    "montevideo", "medellín", "medellin",
})

# Country-level keywords
NA_KEYWORDS_SET = frozenset({"united states", "usa", "america", "canada"})
UK_KEYWORDS_SET = frozenset({"united kingdom", "great britain"})
SA_KEYWORDS_SET = frozenset({"south america", "latin america", "latam"})


def classify_location_region(location_text: Optional[str]) -> str:
    """
    Classifies a location string into a geographic region.
    Returns: 'NORTH_AMERICA', 'UK', 'SOUTH_AMERICA', 'OTHER', or 'UNKNOWN'.
    """
    if not location_text or not isinstance(location_text, str):
        return "UNKNOWN"
    loc = location_text.strip().lower()
    if len(loc) < 2:
        return "UNKNOWN"

    # Check standalone abbreviations with word boundaries
    if re.search(r"\b(us|usa)\b", loc):
        return "NORTH_AMERICA"
    if re.search(r"\b(uk)\b", loc):
        return "UK"

    # Check NA
    for kw in NA_KEYWORDS_SET:
        if kw in loc:
            return "NORTH_AMERICA"
    for state in NA_STATES_SET:
        if state in loc:
            return "NORTH_AMERICA"
    for city in NA_CITIES_SET:
        if city in loc:
            return "NORTH_AMERICA"
    for prov in CA_PROVINCES_SET:
        if prov in loc:
            return "NORTH_AMERICA"
    # US State postal code (e.g. "Dallas, TX")
    if US_STATE_POSTAL_REGEX.match(location_text.strip()):
        return "NORTH_AMERICA"

    # Check UK
    for kw in UK_KEYWORDS_SET:
        if kw in loc:
            return "UK"
    for region in UK_REGIONS_SET:
        if region in loc:
            return "UK"

    # Check SA
    for kw in SA_KEYWORDS_SET:
        if kw in loc:
            return "SOUTH_AMERICA"
    for country in SA_COUNTRIES_SET:
        if country in loc:
            return "SOUTH_AMERICA"
    for city in SA_CITIES_SET:
        if city in loc:
            return "SOUTH_AMERICA"

    # Known non-target regions
    non_target = {
        "india", "china", "japan", "korea", "singapore", "philippines",
        "germany", "france", "netherlands", "spain", "italy",
        "australia", "dubai", "uae", "israel", "russia", "poland",
        "mumbai", "bangalore", "hyderabad", "pune", "chennai", "delhi",
        "berlin", "paris", "amsterdam", "tokyo", "sydney", "melbourne",
    }
    for ind in non_target:
        if ind in loc:
            return "OTHER"

    return "UNKNOWN"


