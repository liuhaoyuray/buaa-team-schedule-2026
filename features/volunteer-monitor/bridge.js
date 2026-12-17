const monitorTransferPrefix = 'buaa-monitor-publish-draft-v1:';
const monitorTransferKey = id => monitorTransferPrefix+id;
const monitorTransferExpiry = key => Number(key.slice(monitorTransferPrefix.length).split('-')[0]);
const validMonitorTransfer = id => /^\d{13}-[0-9a-f-]{36}$/.test(id || '');
const monitorPublishPage = 'https://buaavolunteer.cpolar.top/volunteer-monitor/publish.html';
const originalPublishPage = 'https://liuhaoyuray.github.io/buaa-team-schedule-2026/volunteer-monitor/publish.html';

function openVolunteerMonitorBridge() {
  if ([monitorPublishPage,originalPublishPage].includes(location.href.split(/[?#]/)[0]) && window.top === window.self) {
    document.addEventListener('buaa-monitor-publish-request', async event => {
      let message;
      try { message = JSON.parse(event.detail); } catch { return; }
      const {id,type} = message || {};
      if (!validMonitorTransfer(id) || !['read','clear'].includes(type)) return;
      const reply = data => document.dispatchEvent(new CustomEvent('buaa-monitor-publish-result',{
        detail:JSON.stringify({id,type,...data}),
      }));
      try {
        const key = monitorTransferKey(id);
        if (monitorTransferExpiry(key) < Date.now() || type==='clear') {
          await GM.deleteValue(key);
          return reply({state:'cleared'});
        }
        return reply(await GM.getValue(key) || {state:'missing'});
      } catch {
        reply({state:'error',message:'无法读取篡改猴中的采集批次。'});
      }
    });
    return;
  }
}
