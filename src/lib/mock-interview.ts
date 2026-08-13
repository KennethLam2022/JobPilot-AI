export function evaluateMockAnswer(answer: string) {
  const feedback: string[] = [];
  const followUpTopics: string[] = [];
  const compact = answer.trim();
  if (compact.length < 80) { feedback.push("回答偏短。建议补充背景、你的具体行动和结果。 "); followUpTopics.push("请补充一个具体场景、你的行动和最终结果。"); }
  else feedback.push("回答长度基本够用。下一步检查每个关键判断是否有证据支撑。 ");
  if (!/(我|本人|负责|推动|协调|设计|完成)/.test(compact)) { feedback.push("需要说明“你本人做了什么”，避免只描述团队或项目。 "); followUpTopics.push("在这个案例中，你本人具体负责什么、做了哪些关键动作？"); }
  if (!/(结果|提升|降低|缩短|增长|%|个|天|月|万)/.test(compact)) { feedback.push("建议补充可验证的结果、影响范围或复盘结论。 "); followUpTopics.push("这项工作的结果如何？请补充可核验的指标、影响范围或复盘结论。"); }
  if (!/(挑战|问题|风险|卡点|冲突)/.test(compact)) { feedback.push("可以增加一个关键挑战或卡点，让案例更有说服力。 "); followUpTopics.push("推进过程中最大的挑战或风险是什么？你如何处理？"); }
  return { feedback, followUp: followUpTopics[0] || null };
}

export function reviewAnswer(answer: string) {
  return evaluateMockAnswer(answer).feedback;
}
