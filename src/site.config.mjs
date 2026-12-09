// Main settings for the website. Change these and the whole site updates.
export const SITE = {
  name: 'Beyond the History',
  tagline: 'Real stories. Remarkable people. Lasting history.',
  description:
    'Beyond the History tells true stories of remarkable people, turning points and unsolved mysteries from history, researched and sourced.',
  url: process.env.SITE_URL || 'https://beyondthehistory.org',
  locale: 'en-GB',
  author: 'Beyond the History Editorial',
  contactEmail: 'hello@beyondthehistory.org',
  facebook: '',
  // Paste your Google AdSense publisher id here once approved, e.g. 'ca-pub-1234567890'.
  adsenseClient: '',
  postsPerPage: 12,
};

export const CATEGORIES = [
  { slug: 'people', name: 'Remarkable People', blurb: 'Lives of the brave, brilliant and unforgettable.' },
  { slug: 'history', name: 'History', blurb: 'Turning points, empires and the people who shaped them.' },
  { slug: 'mysteries', name: 'Mysteries', blurb: 'Disappearances, riddles and cases that were never closed.' },
  { slug: 'legends', name: 'Legends & Folklore', blurb: 'Myths, monsters and the true stories that sparked them.' },
  { slug: 'true-crime', name: 'True Crime', blurb: 'Notorious cases from the archives, told factually and with respect for the victims.' },
  { slug: 'lost-places', name: 'Lost Places', blurb: 'Ruins, ghost towns and cities swallowed by time.' },
];
