import { HRMessageRecord } from "./domain";

export function classifyHRMessage(message: string): Pick<HRMessageRecord, "category" | "missingDetails" | "drafts"> {
  const text = message.trim().replace(/\s+/g, "");
  const interviewSignal = /面试|面谈|约(?:个)?(?:时间|面)|安排(?:一下面|面试|沟通)|方便(?:电话|语音|视频|线上|线下|聊聊|沟通)|看(?:了|过).{0,12}简历.{0,12}(?:聊|沟通)|到公司|线上|视频|初试|复试|终面/;
  const salarySignal = /薪资|薪酬|待遇|期望(?:薪资|薪酬|多少)|多少[薪钱kK]|几[薪钱kK]|预算(?:是多少|范围)|薪资范围/;
  const materialSignal = /简历|作品集|身份证|证书|材料|资料|附件|案例|链接|方便(?:发|提供|补充).{0,12}(?:下|吗|么)?/;
  const followUpSignal = /跟进|进展|考虑得怎么样|有消息|还在(?:看|考虑)|是否(?:考虑|方便|有兴趣)|后续(?:怎么|安排)|什么时候(?:方便|能)/;
  const category = interviewSignal.test(text) ? "interview_invite" : salarySignal.test(text) ? "salary" : materialSignal.test(text) ? "information_request" : followUpSignal.test(text) ? "follow_up" : "general";
  const missingDetails = [
    category === "interview_invite" && !/(时间|几点|日期|明天|后天|今天|上午|下午|晚上)/.test(text) ? "面试时间" : "",
    category === "interview_invite" && !/(地点|线上|视频|地址|电话|语音)/.test(text) ? "面试地点或方式" : "",
    category === "salary" && !/(范围|薪资|薪酬|\d+\s*[kK])/.test(text) ? "薪资范围" : "",
    !/到岗|入职/.test(text) ? "到岗时间" : "",
  ].filter(Boolean);
  const drafts = [
    `您好，感谢联系。我已看到您的信息。关于${category === "interview_invite" ? "面试安排" : "岗位沟通"}，我这边愿意继续了解。为便于确认，想请您补充：${missingDetails.join("、") || "后续流程和时间安排"}。谢谢。`,
    `您好，感谢沟通。我对该岗位保持兴趣。结合目前信息，我希望进一步确认${missingDetails.join("、") || "岗位职责、工作方式和后续流程"}，确认后我会及时回复。`,
    `您好，信息已收到。为了避免理解偏差，想再确认${missingDetails.join("、") || "岗位的关键要求及下一步安排"}。我会根据真实经历提供所需材料，不涉及未核实的信息。`,
  ];
  return { category, missingDetails, drafts };
}
