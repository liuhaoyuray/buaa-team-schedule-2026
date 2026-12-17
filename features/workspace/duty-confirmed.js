(() => {
  'use strict';

  const official = /*__CONFIRMED_DUTY__*/;
  const departments = Object.keys(official.sheets);
  const weekdays = ['星期一', '星期二', '星期三', '星期四', '星期五'];
  const slots = [
    {label: '1–2节', start: '08:00', end: '09:35'},
    {label: '3–5节', start: '09:50', end: '12:15'},
    {label: '6–7节', start: '14:00', end: '15:35'},
    {label: '8–10节', start: '15:50', end: '18:15'},
  ];
  const shanghaiClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const cells = Object.fromEntries(departments.map(department => [
    department,
    official.sheets[department].map(row => row.map(value => String(value ?? '')
      .split(/\r?\n/).map(name => name.replace(/\s+/g, '')).filter(Boolean).join('\n'))),
  ]));
  const dutyNames = value => value.split('\n').filter(Boolean).map(v=>v.replace(/[（(]线上[）)]$/,''));
  const names = Object.fromEntries(departments.map(department=>[department,
    [...new Set(cells[department].flat().flatMap(dutyNames))].sort((a,b)=>a.localeCompare(b,'zh'))]));
  const pinKey='buaa-pinned-duty-'+DATA.meta.week1;
  let pinned=null;
  try{
    const saved=JSON.parse(localStorage.getItem(pinKey));
    if(saved&&departments.includes(saved.department)&&names[saved.department].includes(saved.name))pinned=saved;
  }catch{}
  let current = pinned?.department||departments[0];
  let visibleSlot = null;

  function statusAt(instant) {
    const parts = Object.fromEntries(shanghaiClock.formatToParts(instant).map(({type, value}) => [type, value]));
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    const time = `${parts.hour}:${parts.minute}`;
    const day = scheduledDay(date);
    const slot = slots.findIndex(({start, end}) => time >= start && time < end);
    return {time, date, slot, day, active: day !== null && slot >= 0 && hasDuty(slot, day)};
  }

  function scheduledDay(date) {
    const info = E.dayInfo(date, DATA, storeState.rules);
    const firstDay = DATA.meta.dutyModule?.start ?? DATA.meta.week1;
    const endWeek = DATA.meta.dutyModule?.endWeek ?? DATA.meta.teachingWeeks;
    return date >= firstDay && info.valid && info.week <= endWeek && info.day <= weekdays.length && !info.stop ? info.day - 1 : null;
  }

  function hasDuty(slot, day) {
    return departments.some(department => Boolean(cells[department][slot]?.[day]));
  }

  function nextDuty({date, time},match=hasDuty) {
    const start = Date.parse(DATA.meta.week1 + 'T00:00:00Z');
    const endWeek = Math.min(DATA.meta.maxWeek, DATA.meta.dutyModule?.endWeek ?? DATA.meta.teachingWeeks);
    const dayMs = 86400000;
    const last = start + (endWeek * 7 - 1) * dayMs;
    const scanFrom = Date.parse((DATA.meta.dutyModule?.start ?? DATA.meta.week1) + 'T00:00:00Z');
    for (let ms = Math.max(Date.parse(date + 'T00:00:00Z'), scanFrom); ms <= last; ms += dayMs) {
      const candidate = new Date(ms).toISOString().slice(0, 10);
      const day = scheduledDay(candidate);
      if (day === null) continue;
      const slot = slots.findIndex((shift, index) => (candidate !== date || shift.start > time) && match(index, day));
      if (slot >= 0) return {date: candidate, day, slot};
    }
    return null;
  }

  function shiftLabel(shift, today) {
    const [, month, day] = shift.date.split('-').map(Number);
    const relative = shift.date === today ? '今天' : month + '月' + day + '日';
    const {start, end} = slots[shift.slot];
    return relative + '（' + weekdays[shift.day] + '）' + start + '–' + end;
  }

  const person=$('dutyPerson');
  function fillPeople(selected=''){
    person.replaceChildren(new Option('按姓名查班次',''));
    for(const name of names[current])person.add(new Option(name,name));
    person.value=selected;
  }
  fillPeople(pinned?.name);
  function personalShift(status,department,name){
    const match=(slot,day)=>dutyNames(cells[department][slot][day]).includes(name);
    const now=status.active&&match(status.slot,status.day);
    const shift=now?status:nextDuty(status,match);
    if(!shift)return {text:'本学期暂无后续班次'};
    const row=cells[department][shift.slot][shift.day];
    const online=row.split('\n').some(v=>dutyNames(v)[0]===name&&/[（(]线上[）)]$/.test(v));
    return {day:shift.day,text:(now?'正在值班':'下一班')+' · '+shiftLabel(shift,status.date)+(online?' · 线上':'')};
  }
  function isPinned(){return pinned?.department===current&&pinned.name===person.value;}
  function personalView(status){
    const name=person.value;
    $('dutyPersonal').hidden=!name;
    if(name){
      $('dutyPersonalTitle').textContent=name+'的班次';
      $('dutyPersonalNext').textContent=personalShift(status,current,name).text;
      const week=[];
      weekdays.forEach((weekday,day)=>slots.forEach(({label},slot)=>{
        const value=cells[current][slot][day].split('\n').find(v=>dutyNames(v)[0]===name);
        if(value)week.push(weekday+' '+label+(value!==name?'（线上）':''));
      }));
      $('dutyPersonalWeek').textContent='每周安排　'+week.join('、');
      $('dutyPin').textContent=isPinned()?'取消固定':'固定到首页';
      $('dutyPin').setAttribute('aria-pressed',String(isPinned()));
    }
    const home=$('wsPinnedDuty');
    home.hidden=!pinned;
    if(pinned){
      home.querySelector('strong').textContent=pinned.name+' · '+pinned.department;
      home.querySelector('span').textContent=personalShift(status,pinned.department,pinned.name).text;
    }
  }
  const dayPicker=$('dutyDay');
  const today=statusAt(new Date());
  dayPicker.add(new Option('全周',''));
  weekdays.forEach((label,i)=>dayPicker.add(new Option(label,String(i))));
  dayPicker.value=String(today.day??nextDuty(today)?.day??0);
  dayPicker.onchange=()=>renderTable(statusAt(new Date()));
  function focusShift(){
    const status=statusAt(new Date());
    dayPicker.value=String(person.value?(personalShift(status,current,person.value).day??''):(status.day??nextDuty(status)?.day??''));
    renderTable(status);
  }
  person.onchange=focusShift;
  $('dutyPin').onclick=()=>{
    if(!person.value)return;
    const updated=isPinned()?null:{name:person.value,department:current};
    try{
      if(updated)localStorage.setItem(pinKey,JSON.stringify(updated));
      else localStorage.removeItem(pinKey);
    }catch{toast('浏览器未允许保存，请检查设置');return;}
    pinned=updated;personalView(statusAt(new Date()));
    toast(pinned?'已固定到本机首页':'已取消固定');
  };
  $('wsPinnedDuty').onclick=()=>{
    if(!pinned)return;
    current=pinned.department;fillPeople(pinned.name);focusShift();
    window.WorkspaceApp.route('duty',true);
  };
  function renderTable(status) {
    personalView(status);
    document.querySelectorAll('[data-confirmed-dept]').forEach(button => {
      const selected = button.dataset.confirmedDept === current;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    const outside=i=>dayPicker.value!==''&&Number(dayPicker.value)!==i?' data-other-day':'';
    const head = weekdays.map((label,i) => '<th scope="col"'+outside(i)+'>' + label + '</th>').join('');
    $('confirmedDutyTable').classList.toggle('day-only',dayPicker.value!=='');
    const body = cells[current].map((row, slotIndex) => {
      const {label, start, end} = slots[slotIndex];
      const html = row.map((value, dayIndex) => {
        const now = status.active && status.slot === slotIndex && status.day === dayIndex;
        return '<td'+outside(dayIndex) + (now ? ' class="confirmed-duty-now" aria-current="time"' : '') + '>'
          + (value?value.split('\n').map(v=>person.value&&dutyNames(v)[0]===person.value?'<mark>'+escapeHTML(v)+'</mark>':escapeHTML(v)).join('\n'):'—') + '</td>';
      }).join('');
      return '<tr><th scope="row">' + label + '<br>' + start + '–' + end + '</th>' + html + '</tr>';
    }).join('');
    $('confirmedDutyTable').innerHTML = '<table><thead><tr><th scope="col">时间</th>' + head
      + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  function refresh() {
    const status = statusAt(new Date());
    const {active, date, time, slot} = status;
    const shift = active ? status : nextDuty(status);
    const clock = '北京时间 ' + time;
    $('wsDutyTitle').textContent = active ? '当前值班' : shift ? '下一班' : '值班安排';
    $('wsDutyTime').textContent = clock + ' · ' +
      (shift ? shiftLabel(shift, date) : '本学期暂无后续值班');
    for (const department of departments) {
      const target = document.querySelector('[data-current-duty="' + department + '"]');
      const people = shift && cells[department][shift.slot]?.[shift.day];
      target.textContent = people ? people.split('\n').join('、') : shift ? '该时段暂无安排' : '—';
    }
    const key = active ? date + ':' + slot : '';
    if (key !== visibleSlot) {
      visibleSlot = key;
      renderTable(status);
    }else if(pinned||person.value)personalView(status);
  }

  document.querySelectorAll('[data-confirmed-dept]').forEach(button => {
    button.onclick = () => {
      if(current!==button.dataset.confirmedDept){current=button.dataset.confirmedDept;fillPeople();}
      renderTable(statusAt(new Date()));
    };
  });
  $('confirmedDutyExport').onclick = () => {
    const quote = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';
    const rows = departments.flatMap(department => [
      [department, ...weekdays],
      ...cells[department].map((row, index) => {
        const {label, start, end} = slots[index];
        return [label + ' ' + start + '–' + end, ...row];
      }),
      [],
    ]);
    download('已确定值班表.csv', '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  };

  if(pinned)focusShift();
  refresh();
  setInterval(refresh, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
