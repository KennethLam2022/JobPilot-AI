import { analyzeJob, getInterviewPreflight } from "./analysis";
import { CandidateProfile, CandidateFactField, JobWorkspace, matchScoreMax } from "./domain";

export type AssistantReply = {
  status?: "normal" | "insufficient_info" | "blocked" | "system_error";
  title: string;
  answer: string;
  suggestions: string[];
  profileUpdate?: { field: CandidateFactField; value: string; label: string };
};

const fieldLabels: Record<CandidateFactField, string> = {
  education: "教育背景",
  experience: "工作或项目经历",
  strengths: "核心优势",
  constraints: "求职条件",
  salary: "薪资期望",
  targetRoles: "目标岗位",
};

function inferField(value: string): CandidateFactField | null {
  if (/(学历|学校|本科|硕士|mba|专业)/i.test(value)) return "education";
  if (/(经历|项目|负责|交付|协调|工作)/.test(value)) return "experience";
  if (/(优势|技能|能力|擅长|熟悉)/.test(value)) return "strengths";
  if (/(薪资|k\b|到岗|双休|驻场|城市|地点)/i.test(value)) return "constraints";
  if (/(岗位|产品经理|项目经理|工程师|运营)/.test(value)) return "targetRoles";
  return null;
}

function profileUpdateFrom(input: string): AssistantReply["profileUpdate"] | undefined {
  const match = input.match(/(?:补充|添加|写入|更新|修改)[^：:]{0,18}[：:]\s*(.+)/);
  const value = match?.[1]?.trim();
  if (!value) return undefined;
  const field = inferField(input) ?? inferField(value);
  return field ? { field, value, label: fieldLabels[field] } : undefined;
}

export function answerAssistant(input: string, profile: CandidateProfile, job: JobWorkspace | null): AssistantReply {
  const question = input.trim();
  if (!question) return { title: "可以从一个具体问题开始", answer: "我只协助 JobPilot AI 的使用、当前职位判断、面试准备和已确认资料的补充，不处理平台账号、验证码、Cookie 或自动投递。", suggestions: ["如何导入 JD？", "这个职位下一步该做什么？", "如何补充项目经历？"] };

  const update = profileUpdateFrom(question);
  if (update) return { title: "已生成资料补充建议", answer: `建议将这段已确认内容补充到“${update.label}”。写入前请确认它是你的真实经历或明确偏好。`, suggestions: ["确认后写入画像", "若归类不准确，请改用画像页面手动填写", "保存画像后重新分析相关职位"], profileUpdate: update };

  if (/(导入|上传|pdf|word|图片|ocr|jd)/i.test(question)) return { title: "导入职位与资料", answer: "在“职位发现 → 导入 JD”中可粘贴文本或上传 TXT、Markdown、DOCX、PDF、图片。PDF 会先使用 Open Data Loader，再尝试第二 PDF 文本引擎，最后才自动 OCR；所有解析结果都需要人工核对，原始文件不会作为长期业务数据保存。", suggestions: ["先填写职位来源和原始链接", "JD 不完整时标记为待确认", "创建工作区后执行初筛"] };

  if (/(平台|登录|授权|猎聘|boss|51job|智联|linkedin|cookie|token|密码|验证码|自动投递|自动沟通)/i.test(question)) return { title: "平台与授权边界", answer: "猎聘公开职位可无需登录进行只读搜索和详情导入；BOSS、51job、智联由用户在专用 Chrome 中完成登录后再搜索。应用不会读取 Cookie、密码、验证码或完整 Token，也不会自动投递或自动沟通。", suggestions: ["在招聘平台页查看当前接入方式", "网络或登录失败时不要标记职位下线", "可改用手工 JD 导入"] };

  if (job && /(职位|匹配|分数|投递|下一步|值得)/.test(question)) {
    const analysis = analyzeJob(job, profile);
    const preflight = getInterviewPreflight(job, profile);
    const attention = preflight.filter((item) => item.state !== "pass").map((item) => item.label);
    return { title: `${job.title} 的下一步建议`, answer: `当前匹配参考分为 ${analysis.score}/${matchScoreMax}。${analysis.redFlags.length ? `需要优先确认：${analysis.redFlags[0]}。` : "暂未发现明确红线，但仍建议核对工作制与职责边界。"}${attention.length ? `进入新一轮面试准备前，建议先补齐：${attention.join("、")}。` : "资料完整度可支持继续准备。"}`, suggestions: ["查看原始 JD 与证据对照", "必要时纠正匹配结论并重新评分", "确认职位仍在线后生成面试准备"] };
  }

  if (/(面试|回答|hr|业务面|终面|准备)/i.test(question)) return { title: "面试准备怎么用", answer: "高频问题用于提前组织真实证据；模拟面试用于训练临场表达，两者共用同一职位的准备包但不混用答案。收到面试反馈后先记录确认事实，再生成新的准备版本。", suggestions: ["先补充项目结果数字和职责边界", "区分 HR、业务、专业和终面问题", "导出准备材料前逐条核对事实"] };

  return { title: "我能协助的范围", answer: "我可以说明应用流程、解释当前职位的匹配与面试准备、提示资料缺口，并协助把你确认的内容补充到画像。对于平台账号、验证码、隐私凭据和实际投递，请由你在官方页面完成。", suggestions: ["问我：如何导入 JD？", "问我：这个职位下一步该做什么？", "输入：补充经历：我负责……"] };
}
