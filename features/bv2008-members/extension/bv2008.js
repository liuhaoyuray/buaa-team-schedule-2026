(() => {
  if (globalThis.__buaaMemberAdapter) return;


  const supportedSite = () => location.protocol === 'https:' && /^(?:www\.|test1\.)?bv2008\.cn$/.test(location.hostname);
  const memberRoute = '#/volunteerManage/myMembers';
  const clean = text => String(text || '').replace(/\s+/g, '');
  const displayed = element => element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility === 'visible';
  const visible = element => displayed(element) && !element.closest('[aria-hidden="true"]');
  const find = (scope, selector, label) => {
    const matches = [...scope.querySelectorAll(selector)]
      .filter(element => visible(element) && clean(element.textContent) === label);
    return matches.length === 1 ? matches[0] : null;
  };
  const addButton = () => find(document, 'button', '添加成员');
  const dialog = () => {
    const dialogs = [...document.querySelectorAll('[role="dialog"], .ant-modal')]
      .filter(element => visible(element) && element.querySelector('#basic_name, #basic_certNo'));
    return dialogs.find(element => !dialogs.some(other => other !== element && element.contains(other))) || null;
  };
  const enabled = button => button && !button.disabled &&
    button.getAttribute('aria-disabled') !== 'true' && !button.classList.contains('ant-btn-loading');

  function readTarget(requireAddButton = true) {
    if (!supportedSite() || location.hash.split('?')[0] !== memberRoute) {
      return {reason: '请打开志愿北京的「志愿者管理 → 我的成员 → 正式成员」。'};
    }
    const group = readGroup();
    if (!group) return {reason: '页面已连接，但尚未读到当前团体。请刷新官网，等右上角显示团体名称后重试。'};
    if (requireAddButton && !addButton()) {
      return {reason: '已识别当前团体，请点「正式成员」，等列表上的「添加成员」按钮出现后重试。'};
    }
    return group;
  }

  function readGroup() {
    if (!supportedSite()) return null;
    let value = null;
    const receive = event => {
      try { value = JSON.parse(event.detail); } catch {}
    };
    document.addEventListener('buaa-volunteer-group-result', receive, {once: true});
    document.dispatchEvent(new Event('buaa-volunteer-read-group'));
    document.removeEventListener('buaa-volunteer-group-result', receive);
    return value && typeof value.id === 'string' && typeof value.name === 'string' ? value : null;
  }

  const wait = (check, timeout) => new Promise((resolve, reject) => {
    const observer = new MutationObserver(inspect);
    let finished = false;
    const timer = setTimeout(() => { inspect(); finish(null); }, timeout);
    const poll = setInterval(inspect, 100);
    function finish(value, error) {
      if (finished) return;
      finished = true;
      observer.disconnect();
      removeEventListener('storage', inspect);
      removeEventListener('hashchange', inspect);
      clearTimeout(timer);
      clearInterval(poll);
      if (error) reject(error);
      else resolve(value);
    }
    function inspect() {
      if (finished) return;
      try {
        const value = check();
        if (value) finish(value);
      } catch (error) {
        finish(null, error);
      }
    }
    observer.observe(document.body, {subtree: true, childList: true, attributes: true, characterData: true});
    addEventListener('storage', inspect);
    addEventListener('hashchange', inspect);
    inspect();
  });

  const timing = {page: 45000, search: 60000, submit: 90000, stable: 350, memberBusy: 20000, lateResult: 5000};
  const isLoading = scope => [...scope.querySelectorAll(
    '.ant-spin-spinning, .ant-btn-loading, .ant-skeleton, [aria-busy="true"]'
  )].some(visible);

  function waitStable(check, timeout, stableFor = timing.stable, fingerprint = () => true) {
    let since = 0;
    let previous;
    return wait(() => {
      const result = check();
      if (!result) {
        since = 0;
        previous = undefined;
        return null;
      }
      const current = fingerprint();
      if (!since || current !== previous) {
        since = Date.now();
        previous = current;
      }
      const duration = typeof stableFor === 'function' ? stableFor(result) : stableFor;
      return Date.now() - since >= duration ? result : null;
    }, timeout);
  }

  const isMemberFeedback = result => ['not-registered','invalid-identity','request-error'].includes(result?.code);

  function memberStop(text) {
    if (!/操作频繁|请求频繁|过于频繁|验证码|安全验证|登录失效|登录过期|重新登录|请先登录|次数.{0,10}(?:上限|限制|用完)|(?:今日|今天|当日).{0,18}(?:无法|不能|禁止|限制|暂停)|明天再试|明日再试|(?:连续|累计).{0,12}(?:5|五)次/.test(text)) return null;
    const reason = '官网要求验证、重新登录或已限制操作，请检查官网提示。';
    return {status:'unknown',reason,pause:reason};
  }

  async function submitAndWait(form, button, changed, recognize, readRejection = () => null, member = null) {
    const before = new Map(notices().map(({element, text}) => [element, text]));
    let success = null;
    let memberFeedback = null;
    let candidate = null;
    let since = 0;
    let loadingSince = null;
    let uncertainNotice = false;
    let lastKnown = null;
    const started = Date.now();
    button.click();
    return wait(() => {
      if (changed()) {
        const reason = '提交期间目标页面或团体发生变化，请先核对。';
        return {status: 'unknown', reason, pause: reason};
      }
      let current = null;
      let key = '';
      for (const {element, text} of notices()) {
        const inlineError = form.contains(element) && element.matches('.ant-form-item-explain-error');
        const fresh = text && before.get(element) !== text;
        if (!fresh && !inlineError) continue;
        const restriction = member && memberStop(text);
        if (restriction) return restriction;
        const recognized = fresh ? recognize(element, text) : null;
        if (member && !recognized) uncertainNotice = true;
        if (recognized) lastKnown = recognized;
        if (isMemberFeedback(recognized)) memberFeedback = recognized;
        else if (inlineError && text) {
          current = {status: 'rejected', reason: '官网校验姓名或证件号码未通过'};
          key = text;
        } else if (recognized?.status === 'added') success = recognized;
        else if (recognized) {
          current = recognized;
          key = text;
        }
      }
      const open = form.isConnected && visible(form);
      if (success && !open) return success;
      const explicitRejection = readRejection();
      if (!success && (memberFeedback || explicitRejection)) return memberFeedback || explicitRejection.result;
      const loading = open && (isLoading(form) || !enabled(button));
      if (member) {
        if (loading) loadingSince ??= Date.now();
        else loadingSince = null;
        if (loadingSince !== null && Date.now()-loadingSince >= timing.memberBusy) {
          // Only the original member modal may be cancelled. A closed modal is not proof of failure.
          if (dialog() !== form || !member.unchanged()) {
            const reason = '添加表单内容已变化，请核对当前成员。';
            return {status:'unknown',reason,pause:reason};
          }
          return {stalled:true,known:success || lastKnown || current,uncertainNotice,before};
        }
      }
      if (success) return null;
      if (!current || loading) {
        candidate = null;
        since = 0;
        return null;
      }
      if (key !== candidate) {
        candidate = key;
        since = Date.now();
      }
      return Date.now() - started >= 2500 && Date.now() - since >= 1800 ? current : null;
    }, timing.submit);
  }

  function fill(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.dispatchEvent(new Event('change', {bubbles: true}));
  }

  const notices = () => [...document.querySelectorAll(
    '.ant-message-notice, .ant-notification-notice, [role="alert"], .ant-form-item-explain-error'
  )].filter(visible).map(element => ({element, text: clean(element.textContent)}));

  function classify(text) {
    // A request error says nothing about registration or whether the write reached the server.
    if (/请求未(?:被)?正确处理/.test(text)) {
      return {status:'unknown',code:'request-error',reason:'官网提示“请求未正确处理”，请先核对是否已在团。'};
    }
    if (/(?:尚未|还未|仍未|暂未|还没有|没有|未)(?:在(?:本|当前)?平台)?(?:实名)?注册(?:成为|为|成)?(?:实名)?志愿者|(?:志愿者|(?:该|此)(?:用户|人员))(?:尚未|还未|仍未|暂未|还没有|没有|未)(?:在(?:本|当前)?平台)?(?:实名)?注册/.test(text)) {
      return {status: 'rejected', code: 'not-registered', reason: '官网提示尚未注册为志愿者'};
    }
    if (/^(?:您|你)?当前输入的信息有误[，,。]?请重试[。！!]*$/.test(text)) {
      return {status: 'rejected', code: 'invalid-identity', reason: '官网提示输入信息有误，请核对姓名和证件号码'};
    }
    if (text === '添加成功') return {status: 'added', reason: '官网提示添加成功'};
    if (/已经?是.{0,12}成员|已(?:经)?加入.{0,12}(?:团体|组织)|已(?:经)?被?添加.{0,12}(?:团体|组织|成员)/.test(text)) {
      return {status: 'existing', reason: '官网提示已是成员'};
    }
    if (/姓名不能为空|证件号码不能为空|(?:证件|身份证)(?:号码|号)?(?:格式)?(?:有误|错误|无效|不正确)|请输入(?:正确|有效)的?(?:身份证|证件)/.test(text)) {
      return {status: 'rejected', reason: '官网校验姓名或证件号码未通过'};
    }
    if (/未(?:查询|查找|搜索|找)到.{0,12}志愿者|志愿者.{0,12}(?:不存在|未注册|未实名)|姓名.{0,12}(?:证件|身份证).{0,10}不匹配/.test(text)) {
      return {status: 'rejected', reason: '官网未匹配到可添加的志愿者'};
    }
    return null;
  }

  function watchMemberFeedback(form) {
    const previous = new Map();
    let seen = null;
    const popupFor = element => {
      const candidate = element.closest('.ant-modal-confirm, [role="alertdialog"], [role="dialog"], .ant-modal');
      return candidate && !form.contains(candidate) && !candidate.contains(form) ? candidate : null;
    };
    function scan(node, visit) {
      const inspect = textNode => {
        if (!/注册|输入|有误|重试|请求|正确|处理/.test(textNode.data)) return;
        // A single line may use several spans without a notice class or role.
        let element = textNode.parentElement;
        for (let depth = 0; depth < 4 && element && element !== document.body; depth++, element = element.parentElement) {
          if (element.matches('script, style, textarea')) return;
          const text = clean(element.textContent);
          if (text.length > 160) return;
          if (isMemberFeedback(classify(text)) && !memberStop(text) && visible(element)) {
            visit(element, text);
            return;
          }
        }
      };
      if (node.nodeType === Node.TEXT_NODE) {
        inspect(node);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) inspect(text);
      }
    }
    scan(document.body, (element, text) => previous.set(element, text));
    const accept = (element, text, reissued = false) => {
      if (!reissued && previous.get(element) === text) return;
      const popup = popupFor(element);
      if (!seen || popup) {
        const notice = element.closest('.ant-message-notice, .ant-notification-notice, [role="alert"]') || element;
        seen = {result: classify(text), popup, notice};
      }
    };
    const onChanges = records => {
      for (const record of records) {
        if (record.type === 'childList') {
          for (const node of record.addedNodes) scan(node, (element, text) => accept(element, text, true));
        } else if (record.type === 'characterData') {
          scan(record.target, (element, text) => accept(element, text, true));
        } else {
          for (const element of previous.keys()) {
            if (record.target.contains(element) && !displayed(element)) previous.delete(element);
          }
          scan(record.target, accept);
        }
      }
    };
    const observer = new MutationObserver(onChanges);
    observer.observe(document.body, {subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']});
    return {
      read() {
        onChanges(observer.takeRecords());
        return seen;
      },
      capture: accept,
      stop: () => observer.disconnect(),
    };
  }

  async function dismissMemberDialog(element, labels) {
    const gone = () => !element.isConnected || !visible(element);
    const ready = await wait(() => {
      if (gone()) return {closed: true};
      const button = labels.map(label => find(element, 'button', label)).find(enabled) ||
        [...element.querySelectorAll('.ant-modal-close, button[aria-label="Close"], button[aria-label="关闭"]')]
          .find(candidate => visible(candidate) && enabled(candidate));
      return button ? {button} : null;
    }, 5000);
    if (!ready) return false;
    if (ready.closed) return true;
    ready.button.click();
    return !!await wait(gone, 5000);
  }

  async function closeMemberForm(form, result, popup) {
    if (popup && !await dismissMemberDialog(popup, ['知道了', '我知道了', '确定', '确认', '关闭'])) {
      return {...result, pause: '已记录本条结果。请关闭官网提示，再继续添加。'};
    }
    if (!await dismissMemberDialog(form, ['取消', '关闭'])) {
      return {...result, pause: '已记录本条结果。请关闭添加成员弹窗，再继续添加。'};
    }
    return result;
  }

  let busy = false;
  let previousMemberNotice = null;

  async function settleMemberFeedback(form, result, rejection) {
    if (result.pause) return result;
    if (isMemberFeedback(result)) previousMemberNotice = rejection?.notice || null;
    return closeMemberForm(form, result, isMemberFeedback(result) ? rejection?.popup : null);
  }

  // Keep listening while the dialog closes. A server response can arrive after Cancel.
  async function recoverSpinner(form, state, changed, rejection) {
    const paused = reason => ({status:'unknown',reason,pause:reason});
    const changedResult = () => paused('团体、页面或添加表单已变化，已保留进度。');
    let known = state.known;
    let uncertain = state.uncertainNotice;
    const inspect = () => {
      if (changed()) return changedResult();
      for (const {element,text} of notices()) {
        if (!text || state.before.get(element)===text) continue;
        const stop = memberStop(text);
        if (stop) return stop;
        const result = classify(text);
        if (!result) uncertain = true;
        else if (result.status==='added' || !known) known = result;
      }
      return known || rejection.read()?.result;
    };
    const prior = inspect();
    if (prior?.pause) return prior;
    if (prior) return settleMemberFeedback(form,prior,rejection.read());
    const cancel = find(form,'button','取消');
    if (dialog()!==form || !enabled(cancel)) return paused('官网仍在处理且无法取消，请核对当前成员。');
    cancel.click();
    const gone = () => !form.isConnected || !visible(form);
    let closedAt = null;
    const result = await wait(()=>{
      const late = inspect();
      if (late) return late;
      if (!gone()) return null;
      closedAt ??= Date.now();
      if (dialog()) return changedResult();
      if (Date.now()-closedAt < timing.lateResult) return null;
      return {status:'unknown',reason:uncertain ? '取消后官网提示无法确认，请核对。' : '官网持续加载，已取消，未收到明确结果。',retrySpinner:!uncertain};
    }, 5000 + timing.lateResult);
    if (!result) return paused('点击取消后官网未恢复，请核对当前成员。');
    if (result.pause || (result.status==='unknown' && !isMemberFeedback(result))) return result;
    return settleMemberFeedback(form,result,rejection.read());
  }

  async function submit({orgId, name, cert, retrySpinner = false}) {
    const blocked = reason => ({status: 'blocked', reason});
    const unknown = reason => ({status: 'unknown', reason});
    if (busy) return blocked('这个官网标签页已有一批正在处理。');
    const targetChanged = () => location.hash.split('?')[0] !== memberRoute || readTarget(false).id !== orgId;
    if (targetChanged()) {
      return blocked('官网团体或页面已变化，请重新核对。');
    }
    if (dialog() || document.querySelector('[role="dialog"][aria-modal="true"]:not([aria-hidden="true"])')) {
      return blocked('请先处理官网已经打开的弹窗，再继续。');
    }
    const previous = retrySpinner ? new Map(notices().map(({element,text})=>[element,text])) : null;
    busy = true;
    let clicked = false;
    let rejection;
    try {
      if (previousMemberNotice) {
        // The same error can be suppressed while its previous toast is still visible.
        const toast = previousMemberNotice;
        const cleared = await wait(() => !toast.isConnected || !displayed(toast) ||
          !isMemberFeedback(classify(clean(toast.textContent))), 15000);
        if (!cleared) return blocked('上一人的官网提示仍在显示。关闭或等提示消失后再继续。');
        previousMemberNotice = null;
      }
      const page = addButton()?.closest('.page-container') || document;
      const ready = await waitStable(() => {
        if (location.hash.split('?')[0] !== memberRoute) return {changed: true};
        const current = readTarget(false);
        if (current.id && current.id !== orgId) return {changed: true};
        return current.id === orgId && enabled(addButton()) && !isLoading(page) ? {button: addButton()} : null;
      }, timing.page);
      if (!ready) return blocked('官网仍在加载，已保留进度。请等待加载结束后继续。');
      if (ready.changed) return blocked('团体或页面已变化，请重新核对。');
      ready.button.click();
      const form = await waitStable(() => {
        const form = dialog();
        return form?.querySelector('input#basic_name') && form.querySelector('input#basic_certNo') &&
          enabled(find(form, 'button', '确定')) && enabled(find(form, 'button', '取消')) &&
          !isLoading(form) ? form : null;
      }, timing.page);
      if (!form) return blocked('没有找到官网的添加成员弹窗。');
      const nameField = form.querySelector('input#basic_name');
      const certField = form.querySelector('input#basic_certNo');
      const confirm = find(form, 'button', '确定');
      const cancel = find(form, 'button', '取消');
      if (!nameField || !certField || !enabled(confirm) || !enabled(cancel)) {
        return blocked('官网表单结构已变化，请检查后再继续。');
      }
      rejection = watchMemberFeedback(form);
      fill(nameField, name);
      fill(certField, cert);
      const filled = await waitStable(() => {
        if (readTarget(false).id !== orgId || location.hash.split('?')[0] !== memberRoute) return null;
        const failure = rejection.read();
        if (failure) return failure;
        if (dialog() !== form || isLoading(form) ||
            nameField.value !== name || certField.value !== cert || !enabled(confirm)) return null;
        const valid = ![...form.querySelectorAll('.ant-form-item-explain-error')]
          .some(element => visible(element) && clean(element.textContent));
        return valid ? {ready: true} : null;
      }, timing.page, result => result.result ? 0 : timing.stable);
      if (!filled) return blocked('官网表单尚未准备好，已暂停并保留进度。');
      if (filled.result) return await settleMemberFeedback(form, filled.result, filled);

      if (previous) {
        // A late result during the reopen still belongs to this same member.
        for (const {element,text} of notices()) {
          if (!text || previous.get(element)===text) continue;
          const stop = memberStop(text);
          if (stop) return stop;
          return await settleMemberFeedback(form,classify(text) || unknown('重试前出现新的官网提示，请核对。'),rejection.read());
        }
      }
      clicked = true;
      const result = await submitAndWait(form, confirm, targetChanged, (element, text) => {
        const recognized = classify(text);
        if (isMemberFeedback(recognized)) rejection.capture(element, text, true);
        return recognized;
      }, rejection.read, {unchanged:()=>nameField.value===name && certField.value===cert});
      if (result?.stalled) return await recoverSpinner(form,result,targetChanged,rejection);

      if (!result) {
        const uncertain = unknown('官网未给出可识别的处理结果，请先到成员列表核对。');
        if (targetChanged() || (visible(form) && isLoading(form))) {
          return {...uncertain, pause: '官网仍在处理或团体页面已变化，已暂停并保留进度。'};
        }
        return await closeMemberForm(form, uncertain, null);
      }
      if (result.code === 'request-error' && form.isConnected && visible(form) &&
          (dialog() !== form || nameField.value !== name || certField.value !== cert)) {
        return {...result, pause:'添加表单已变化，请核对当前成员。'};
      }
      if (result.code === 'request-error' || ['existing', 'rejected'].includes(result.status)) return await settleMemberFeedback(form, result, rejection.read());
      return result;
    } catch {
      if (!clicked) return blocked('官网表单暂不可操作，请检查后再继续。');
      const reason = '提交后读取官网结果时发生异常，请先核对。';
      return {...unknown(reason), pause: reason};
    } finally {
      rejection?.stop();
      busy = false;
    }
  }

  const targetStatus = async () => {
    if (location.hash.split('?')[0] !== memberRoute) return {...readTarget(), busy};
    const ready = await waitStable(() => {
      const current = readTarget();
      return current.id ? current : null;
    }, timing.page);
    return {...(ready || readTarget()), busy};
  };
  const handle = message => {
    if (message.type === 'member-target') return targetStatus();
    if (message.type === 'member-submit') return submit(message);
    return null;
  };
  globalThis.__buaaMemberAdapter = {clean, visible, find, enabled, fill, wait, waitStable, isLoading, timing, submitAndWait, notices, classify, readGroup, handle};
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return;
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('index.html'))) return false;
    if (message.type === 'member-target' || message.type === 'member-submit') {
      handle(message).then(respond, () => respond({status: 'unknown', reason: '官网结果无法确认，请先核对。'}));
      return true;
    }
    return false;
  });
})();
