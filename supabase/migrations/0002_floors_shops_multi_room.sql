-- Floors, shops and several rooms per tenant. Additive: no rows are changed or removed.

-- A unit is a room or a shop on a floor (0 ground, 1 first, 2 second), at a position.
alter table public.rooms
  add column if not exists kind text not null default 'room' check (kind in ('room', 'shop')),
  add column if not exists floor smallint check (floor between 0 and 2),
  add column if not exists position smallint check (position between 1 and 4);

-- One unit per slot (archived units free their slot).
create unique index if not exists rooms_slot_unique
  on public.rooms (owner_id, floor, kind, position)
  where archived = false and floor is not null and position is not null;

-- A tenant may now hold several rooms at once. One tenant per room is still enforced
-- by tenancies_one_open_per_room.
drop index if exists public.tenancies_one_open_per_tenant;
