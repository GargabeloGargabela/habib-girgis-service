// Hash routes. The first entry is the default. `tab` is the bottom-navigation tab to highlight.
import home from './home.js';
import attendance from './attendance.js';
import members from './members.js';
import member from './member.js';
import memberForm from './member-form.js';
import importer from './import.js';
import followups from './followups.js';
import more from './more.js';
import meetings from './meetings.js';
import team from './team.js';
import settings from './settings.js';
import transfer from './transfer.js';
import qrcards from './qrcards.js';
import system from './system.js';
import finance from './finance.js';
import financeDues from './finance-dues.js';
import financeLedger from './finance-ledger.js';
import financeLog from './finance-log.js';
import financeSettings from './finance-settings.js';
import platformServices from './platform.js';
import platformAccount from './platform-account.js';

export const routes = [
  { re: /^home$/, view: home, tab: 'home' },
  { re: /^attendance$/, view: attendance, tab: 'attendance' },
  { re: /^members$/, view: members, tab: 'members' },
  { re: /^members\/new$/, view: memberForm, tab: 'members' },
  { re: /^members\/import$/, view: importer, tab: 'members' },
  { re: /^member\/([^/]+)\/edit$/, view: memberForm, tab: 'members' },
  { re: /^member\/([^/]+)$/, view: member, tab: 'members' },
  { re: /^followups$/, view: followups, tab: 'followups' },
  { re: /^more$/, view: more, tab: 'more' },
  { re: /^meetings$/, view: meetings, tab: 'more' },
  { re: /^team$/, view: team, tab: 'more' },
  { re: /^settings$/, view: settings, tab: 'more' },
  { re: /^transfer$/, view: transfer, tab: 'more' },
  { re: /^qrcards$/, view: qrcards, tab: 'more' },
  { re: /^system$/, view: system, tab: 'more' },
  { re: /^finance$/, view: finance, tab: 'finance' },
  { re: /^finance\/dues$/, view: financeDues, tab: 'finance' },
  { re: /^finance\/ledger$/, view: financeLedger, tab: 'finance' },
  { re: /^finance\/log$/, view: financeLog, tab: 'finance' },
  { re: /^finance\/settings$/, view: financeSettings, tab: 'finance' },
];

// The owner's home, shown while no service is open. The first entry is the default.
export const platformRoutes = [
  { re: /^services$/, view: platformServices, tab: 'services' },
  { re: /^account$/, view: platformAccount, tab: 'account' },
];
