const paths = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z"/>',
  query: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  week: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-12 0v10m6-10v10"/>',
  planner: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-12 5 2 2 4-4"/>',
  duty: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2m6 2V2M8 10h8m-8 4h8m-8 4h4"/>',
  person: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  directory: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2"/>',
  students: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="1.5"/><path d="M5 15a3 3 0 0 1 6 0m2-5h5m-5 4h5"/>',
  bvtools:'<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M7 10h10M7 15h4m5-2v4m-2-2h4"/>',
  'volunteer-monitor': '<path d="M3 4v16h18M6 15l4-4 4 2 6-6"/>',
  office: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8m-8 4h5m0 4h3m-8 0h1"/>',
  colleges: '<path d="m3 9 9-5 9 5-9 5zM6 11v6c3 3 9 3 12 0v-6m3-2v8"/>',
  awards: '<circle cx="12" cy="8" r="5"/><path d="m8 12-2 9 6-3 6 3-2-9"/>',
  'teaching-roster': '<path d="M3 5h6a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H3zM21 5h-6a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h6z"/>',
  league: '<path d="M4 20V4m0 16h16M8 16v-4m5 4V8m5 8v-6"/>',
  gallery: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 5-4 4 3 4-5 5 5"/>',
  lottery: '<path d="M4 10h16v11H4zM3 6h18v4H3zM12 6v15m0-15H8a2 2 0 1 1 2-2l2 2Zm0 0h4a2 2 0 1 0-2-2l-2 2Z"/>',
  settings: '<path d="M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-6 1v4"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  more: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>'
};

export function icon(id) {
  return '<svg class="ws-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[id]+'</svg>';
}

export const routes = {
  home: ['工作台首页', '打开常用操作'],
  query: ['查空闲', '按日期、时段查询空闲人员', '时段查询 查课表'],
  week: ['一周空闲总览', '按教学周比较各节次的空闲人数', '一周总览'],
  planner: ['共同排期', '为选中的同学找共同空闲的时间'],
  duty: ['值班表', '查看、下载两部门每周安排', '值班安排'],
  person: ['个人课表', '按姓名和教学周查看课程'],
  directory: ['部门人员名录', '查找两部门成员及联系方式'],
  students: ['学生信息查询', '查询学籍与志愿者编号', '学生名录 学籍 历史学号'],
  'volunteer-monitor': ['志愿服务数据中心', '年度看板、时长与异常核查', '志愿北京 学生志愿时长监控 自动同步 时长异常'],
  bvtools: ['志愿北京工具箱','添加成员、录入时长、同步活动','志愿时长导入 录时长 批量时长 批量添加志愿者 篡改猴 插件'],
  office: ['报销指南', '按费用类别查看材料清单和填写要点', '报销材料 发票 交通 快递 餐费 加班餐 采购 劳务 财务'],
  colleges: ['学院名单', '查询系号、分团委书记和邮箱', '物资签领表 学院代码 分团委书记 邮箱'],
  awards: ['志愿服务荣誉库', '查找历年获奖人员、项目和团队', '志愿荣誉 五星级'],
  'teaching-roster': ['历届研支团', '按届次查询北航研支团成员及服务单位', '研究生支教团 历届支教名单 派出志愿者'],
  league: ['团统数据', '查询和导出各学院团员统计', '团员 研究生 本科生'],
  gallery: ['活动记录与照片', '新建活动、收集与浏览照片', '照片档案 照片墙 相册 投稿 收图 上传照片 九三'],
  lottery: ['幸运抽奖', '选择人员名单，开始现场抽奖'],
  settings: ['校历与数据设置', '查看课表来源，设置停课或补课日期', '数据与校历']
};

export const groups = [
  {label:'人员与排班', ids:['query','week','planner','person','duty','directory'], sidebar:['query','planner','duty']},
  {label:'志愿服务', ids:['volunteer-monitor','students','bvtools','awards','teaching-roster'], sidebar:['volunteer-monitor','students','bvtools']},
  {label:'事务与档案', ids:['office','colleges','league','gallery','lottery','settings'], sidebar:['office','colleges','gallery']}
];

export const monitorShortcuts=[
  ['annual','年度看板','年度看板','week','全校志愿服务统计与学院对比'],
  ['activity','活动异常','活动异常','planner','按项目累计时长筛查'],
  ['day','单日异常','单日异常','query','按单日累计时长筛查'],
  ['cup','理纯杯辅助评审','理纯杯','awards','分组查看指标与试算得分']
].map(([tab,label,short,art,description])=>({
  id:'monitor-'+tab,label,short,description,icon:icon(art),group:'志愿服务数据中心',
  aliases:'志愿时长',href:'volunteer-monitor/#'+tab,deep:true
}));
export const mobileDefaults=['query','duty','volunteer-monitor'];
export const mobileLabels={
  home:'首页',query:'查空闲',week:'周总览',planner:'共同排期',person:'个人课表',duty:'值班表',
  directory:'部门名录',students:'学生查询','volunteer-monitor':'数据中心',bvtools:'工具箱',office:'报销指南',
  colleges:'学院名单',awards:'荣誉库','teaching-roster':'研支团',league:'团统数据',gallery:'照片墙',
  lottery:'抽奖',settings:'校历设置'
};
export const common = ['query','duty','office','volunteer-monitor','students','bvtools'];
export const homeGroups = [
  {label:'课表与排班',ids:['week','planner','person']},
  {label:'名录与档案',ids:['directory','awards','teaching-roster','gallery']},
  {label:'日常事务',ids:['colleges','league','lottery','settings']}
];
export const standaloneRoutes = {'volunteer-monitor':'volunteer-monitor/'};

export function routeLink(id, detail = false) {
  const [label, description] = routes[id];
  const destination = standaloneRoutes[id];
  const href = destination || '#'+id;
  const newTab = destination ? ' target="_blank" rel="noopener noreferrer"' : '';
  return '<a href="'+href+'"'+newTab+' data-ws-route="'+id+'"><span class="ws-route-icon">'+icon(id)+'</span>'+
    '<span class="ws-route-label"><strong>'+label+'</strong>'+(detail?'<small>'+description+'</small>':'')+'</span>'+
    (detail?'<span class="ws-route-arrow">'+icon('arrow')+'</span>':'')+'</a>';
}
