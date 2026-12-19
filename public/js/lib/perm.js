// What each role may do. The UI hides what a role can't do; the real enforcement is firestore.rules
// (keep the two in sync - see the table at the top of that file).
// `owner` is the platform owner: he works as an admin inside every service and has a few platform-only powers.

export function can(role, { owner = false } = {}) {
  const admin = role === 'admin';
  return {
    admin,
    owner, // platform owner: creates / pauses services, moves members between services, rebuilds the login index
    addMember: true, // any servant can register a newcomer at the door
    editMember: admin,
    deleteMember: admin,
    createServantProfile: admin,
    assignServant: admin,
    markAttendance: true,
    addFollowUp: true,
    manageMeetings: admin,
    manageTeam: admin,
    manageSettings: admin,
    exportData: admin,
    finance: admin, // subscriptions, donations, expenses, balance (rules: admins only, reads included)
    printCards: admin,
  };
}
