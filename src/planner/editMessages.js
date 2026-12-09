// Internal codes stay in tests/logs; people get a reason and a next step.
export function editMessage(error){
 const code=String(error?.message||error||'');
 if(/EDIT_FORBIDDEN|SHARED_ACCESS|SHARED_SERVICE/.test(code))return '无法确认共享旅行的编辑权限，正式行程没有变化。请重新登录或联系创建者。';
 if(/AI_NOT_CONFIGURED|PLANNER_RUNTIME_UNAVAILABLE/.test(code))return '旅行助手尚未连接完整服务，请先完成后端配置。你仍可通过「重排这一天」编辑行程。';
 if(/AI_BUSY|RATE|LIMIT/.test(code))return '本次处理已停止，正式行程没有变化。请稍后再试，或把需求拆成更小的调整。';
 if(/AI_PROVIDER|AI_EXECUTION|AI_INVALID/.test(code))return '助手暂时没能给出可靠的修改方案。原行程已保留，请稍后重试。';
 if(/LOCKED|locked/.test(code))return '调整会改变已锁定景点的日期、顺序或时间。请先解锁相关景点，或选择其他位置。';
 if(/MUST_VISIT|missingMust/.test(code))return '这是必去景点，不能直接删除或替换。请先在旅行需求中取消必去标记。';
 if(/openingHours/.test(code))return '调整后不符合已知营业时间。请换一天，或缩短停留时间后重试。';
 if(/dedicatedDay|parkMeal/.test(code))return '这个大型景区需要独立游玩时段。请把其他活动移到另一天，并检查用餐安排。';
 if(/time|transport|capacity/i.test(code))return '当天时间不足，或交通与活动时段冲突。可减少一个景点、缩短停留，或移到更空闲的一天。';
 if(/DUPLICATE|duplicate/.test(code))return '行程已经包含这个地点或它所属的景区，请选择其他地点。';
 if(/POSITION|DAY/.test(code))return '插入位置或日期已变化，请重新选择目标日期。';
 if(/CANDIDATES|MISSING|NOT_IN_PLAN/.test(code))return '地点列表已更新，请重新选择一个当前可用的地点。';
 return '本次调整没有应用，原行程已保留。请换一个地点或时段后重试。';
}
export function warningMessage(value){
 const code=String(value);if(code.includes('unknownHours'))return '部分营业时间尚未核实，出发前请再次确认。';if(code.includes('estimatedTransport'))return '部分交通耗时仍为估算。';if(code.includes('budget'))return '预计支出可能超过每日预留。';if(/walking|fatigue|count/.test(code))return '当天活动或步行较多，建议留出更多休息。';return '部分地点资料尚待核实。';
}
