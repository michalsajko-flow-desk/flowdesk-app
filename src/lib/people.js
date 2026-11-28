// Register of people (profiles) visible to the signed-in user.
// Filled after loading data; components read it through person() / uname().
let PEOPLE = {};

export const setPeople = map => { PEOPLE = map; };
export const person = id => PEOPLE[id] || null;
export const uname = id => (PEOPLE[id] ? PEOPLE[id].name : 'Neznámy');
export const allPeople = () => Object.values(PEOPLE).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
