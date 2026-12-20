import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

async function load(name) {
  const source = await readFile(new URL('../features/teaching-roster/' + name, import.meta.url), 'utf8');
  const published = await readFile(new URL('../public/teaching-roster/' + name, import.meta.url), 'utf8');
  assert.equal(source === published, true, name + ' is out of sync');
  return JSON.parse(source);
}

test('Teaching roster links service records by volunteer ID and keeps summary snapshots distinct', async () => {
  const roster = await load('data.json');
  const details = await load('service-hours.json');
  const covered = roster.filter(m => m.serviceHours != null);
  const ids = new Set(covered.map(m => m.volunteerId));
  assert.equal(covered.length, ids.size);
  assert.deepEqual(ids, new Set(Object.keys(details)));
  assert.equal(covered.filter(m => m.cohort >= 24 && m.cohort <= 29).length, 128);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  for (const member of covered) {
    assert.match(member.volunteerId, /^\d{15}$/);
    assert.match(member.serviceAsOf, day);
    const {asOf, records} = details[member.volunteerId];
    assert.match(asOf, day);
    let total = 0;
    for (const [i, row] of records.entries()) {
      const [date, name, hours, unit] = row;
      assert.ok(row.length === 3 || row.length === 4);
      assert.match(date, day);
      assert.ok(!i || date <= records[i-1][0]);
      assert.ok(name === null || typeof name === 'string');
      assert.ok(Number.isFinite(hours) && hours >= 0);
      assert.ok(unit == null || typeof unit === 'string');
      total += hours;
    }
    assert.ok(total <= member.serviceHours);
    assert.ok(records.length <= member.serviceCount);
    if (asOf === member.serviceAsOf) {
      assert.equal(total, member.serviceHours);
      assert.equal(records.length, member.serviceCount);
    }
  }
});

test('Teaching cohorts keep the 28th cohort service-site order and contiguous teams', async () => {
  const roster = await load('data.json');
  const reference = roster.filter(m => m.cohort === 28);
  const team = m => m.locality.startsWith('山南市') ? '山南市' : m.locality;
  const order = [...new Set(reference.map(team))];
  assert.deepEqual(order, ['吉木乃县', '吉木萨尔县', '泾源县', '中阳县', '山南市']);
  for (let i = 1; i < roster.length; i++) {
    const previous = roster[i - 1], member = roster[i];
    assert.ok(previous.cohort >= member.cohort);
    if (member.cohort === previous.cohort && member.locality && previous.locality) {
      assert.ok(order.indexOf(team(previous)) <= order.indexOf(team(member)));
    }
  }
});
