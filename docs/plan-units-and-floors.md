# Floors, shops and several rooms per tenant

Built on Dec 13 (migration `0002_floors_shops_multi_room.sql`). Answers given:

- Several rooms: one combined rent on the tenant. Each room keeps its own meter; a month's
  readings are saved one row per meter and shown together as one bill.
- First and second floors: 4 rooms each. Ground floor: 3 rooms and 2 shops.
- Shops have their own meters and the same rent and payment tracking as rooms.

Names: G1 to G3, Shop 1 and 2 (ground), 101 to 104, 201 to 204. Rooms made before this
show under "Not on a floor yet" until placed with Edit.

The original questions were:

1. For a tenant with several rooms: one rent for all of them, or a rent per room?
   One electricity bill, or one per room's meter?
2. How many rooms are on the first and second floors?
3. Do the 2 shops have their own meters, and the same rent and payment tracking as rooms?

## Data model (additive, no data lost)

```sql
-- rooms become "units": a room or a shop on a floor
alter table rooms
  add column kind text not null default 'room' check (kind in ('room', 'shop')),
  add column floor smallint check (floor between 0 and 2),        -- 0 ground, 1 first, 2 second
  add column position smallint check (position between 1 and 4);  -- 1st..4th on that floor
create unique index rooms_unit_unique on rooms (owner_id, floor, kind, position)
  where archived = false and floor is not null;

-- several open stays per tenant: drop only the per-tenant unique index,
-- one tenant per room stays enforced by tenancies_one_open_per_room
drop index tenancies_one_open_per_tenant;

-- if rent is per room (answer 1): rent moves onto the stay, old rows get the tenant's rent
alter table tenancies add column monthly_rent numeric(12,2);
update tenancies t set monthly_rent = x.monthly_rent from tenants x where x.id = t.tenant_id;
```

Existing rooms keep working: they show under "Other" until a floor and position are picked
for them (the edit sheet offers it). The name is then generated, for example
"Ground floor, room 2" or "Shop 1", and can still be overridden.

## App changes

- Add room sheet: floor chips (Ground / First / Second), then position chips (1st to 4th, only
  the free ones), and a Room / Shop switch on the ground floor. Ground floor allows 3 rooms and
  2 shops; other floors' limits come from answer 2.
- Home grid grouped by floor, shops first on the ground floor.
- Tenant: a list of their rooms, "Add another room" next to "Shift room", and move-out per room
  or for all.
- Money (answer 1): rent charges summed per stay when rent is per room; each stay charges its own
  months, so a second room added mid-month starts on its own day.
- Electricity (answer 1/3): bills already carry room_id, so a bill per meter works as it is; the
  bill sheet asks which room when a tenant has more than one.
