// Register of people (profiles) visible to the signed-in user.
// Filled after loading data; components read it through person() / uname().
let PEOPLE = {};

export const setPeople = map => { PEOPLE = map; };
export const person = id => PEOPLE[id] || null;
export const uname = id => (PEOPLE[id] ? PEOPLE[id].name : 'Neznámy');
export const allPeople = () => Object.values(PEOPLE).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
// people of one project (members list from data.projectMembers)
export const projectPeople = (data, projectId) => {
  const ids = new Set(data.projectMembers.filter(m => m.projectId === projectId).map(m => m.userId));
  return allPeople().filter(u => ids.has(u.id));
};
