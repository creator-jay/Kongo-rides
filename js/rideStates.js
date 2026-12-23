// Which user may move a ride from one state to another.
const MOVES = {
  rider: {
    requested: ['cancelled_by_rider'],
    searching: ['cancelled_by_rider'],
    accepted: ['cancelled_by_rider'],
    arrived: ['cancelled_by_rider'],
  },
  driver: {
    accepted: ['arrived', 'cancelled_by_driver'],
    arrived: ['in_progress', 'cancelled_by_driver'],
    in_progress: ['completed'],
  },
};

const ACTIVE = ['accepted', 'arrived', 'in_progress'];
const TERMINAL = ['completed', 'cancelled_by_rider', 'cancelled_by_driver', 'no_drivers_found'];

export const canTransition = (from, to, actor) => MOVES[actor]?.[from]?.includes(to) ?? false;
export const isActive = (status) => ACTIVE.includes(status);
export const isTerminal = (status) => TERMINAL.includes(status);
