from __future__ import annotations

from pathlib import Path
from shutil import copy2

from docx import Document


SOURCE = Path(r"D:\projects\项目PRD等文档\职航AI\07-职航AI产品需求文档-PRD-v2.docx")
OUTPUT = Path(r"D:\projects\项目PRD等文档\职航AI\正式版v1.0\07-JobPilotAI产品需求文档-PRD-v1.0.docx")


def replace_all(text: str) -> str:
    replacements = {
        "v2.0": "v1.0",
        "V2.0": "v1.0",
        "2.0": "1.0",
        "v1.5": "后续版本",
        "v2.0": "后续版本",
        "v1.0 前必须闭环": "正式版必须闭环",
        "产品规划稿，待评审": "正式版，以当前实现为准",
        "首期": "当前版本",
    }
    for old, new in replacements.items():
        text = text.replace(old, new)
    return text


def set_cell(cell, text: str) -> None:
    cell.text = replace_all(text)


def update_paragraphs(doc: Document) -> None:
    paragraph_replacements = {
        "本 PRD 定义职航 AI 的目标用户、核心问题、价值定位、业务边界、功能优先级、指标体系和商业化路径，用于统一产品、设计、研发、测试和运营的决策依据。v2.0 将已验证的全流程能力抽象为面向普通用户的网页产品，不以命令、文件结构或技术细节作为用户使用前提。":
            "本 PRD 定义 JobPilot AI（职航 AI）当前正式版的目标用户、核心问题、价值定位、业务边界、功能优先级、指标体系和验收口径，用于统一产品、设计、研发、测试和后续维护。本文档以当前独立项目的真实实现为基线，不以命令、文件结构或开发阶段编号作为用户使用前提。",
        "职航 AI 的内置候选库是职位追踪、资料沉淀和行动管理的唯一核心入口；不要求用户安装 Obsidian、Notion 或维护个人表格。第三方工具仅作为可选导出目标，不能成为关键流程依赖。":
            "JobPilot AI 的候选库、面试中心和职位归档共同组成职位追踪、资料沉淀和行动管理的核心入口；用户不需要安装 Obsidian、Notion 或维护个人表格才能完成求职闭环。第三方工具仅作为可选导出目标，不能成为关键流程依赖。",
        "本 PRD 使用的竞品分组与能力观察，来自用户此前整理的公开资料和产品页面线索。竞品功能、价格、地区覆盖、数据来源和自动化能力变化较快，在产品立项、融资材料或公开宣传中使用前，需由产品负责人完成逐项二次核验并记录核验日期。":
            "本 PRD 使用的竞品分组与能力观察，用于说明产品取舍和当前实现边界，不构成对其他产品功能、价格或数据处理方式的承诺。外部平台规则、页面结构和模型能力会变化，涉及公开宣传或正式商业决策时，应重新核验并记录日期。",
        "1. 当前原型的浏览器 localStorage 仅用于演示和低风险偏好缓存，不作为正式敏感数据存储方案；本地优先 Web 应逐步迁移至 IndexedDB，并通过浏览器安全能力保护本地数据。 2. 正式云端版使用 PostgreSQL 作为业务数据存储，密钥类字段使用 AES-256-GCM 加密；加密主密钥由 KMS/密钥管理服务托管，不与密文保存在同一业务库中。 3. 后续桌面版使用 SQLite 管理结构化业务数据，Windows 使用 Credential Manager、macOS 使用 Keychain 管理密钥；SQLite 不是浏览器版跨设备同步的替代品。 4. Obsidian、Notion 等只提供可选导出或同步，不是产品使用、备份和恢复的前置条件。 5. 用户可导出、删除和恢复自己的业务数据；删除密钥后，相关模型或平台连接必须立即不可用并提示重新授权。":
            "1. 当前版本的业务数据使用浏览器 IndexedDB 持久化保存，覆盖画像、职位工作区、候选库、面试、材料、归档和任务记录；刷新页面、切换页面或重启本地服务不应清空已保存数据。 2. 模型配置独立保存并加密处理，API Key 不进入业务备份、导出、日志或普通页面展示。 3. 招聘平台登录状态由用户控制的专用 Chrome / CDP 会话负责，应用不提取 Cookie、密码、验证码或平台 Token。 4. JSON 备份与恢复只处理业务数据，导入时执行结构校验，敏感字段不得写入备份。 5. 用户可按范围清理画像、职位或面试资料；归档默认替代物理删除，并支持恢复。",
        "职航 AI 的首要目标是成为用户在求职周期内可信赖的“决策工作台”，而不是又一个内容生成器。首期研发应优先保证冷启动、职位判断、候选池、面试准备和手动跟踪之间的连续性；在可解释、隐私和人工确认三个底线稳定后，再扩展更多来源、更多模型和商业化服务。":
            "JobPilot AI 的当前目标是成为用户在求职周期内可信赖的本地优先决策工作台，而不是又一个内容生成器。正式版优先保证冷启动、可信画像、职位判断、候选库、面试中心、人工投递、结果记录和归档之间的连续性；跨门户一键编排、自动投递、自动沟通、云端多端同步和 Gmail 接入不属于当前版本范围。",
    }
    for paragraph in doc.paragraphs:
        text = paragraph.text
        new_text = paragraph_replacements.get(text, replace_all(text))
        if new_text != text:
            paragraph.text = new_text


def update_tables(doc: Document) -> None:
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                cell.text = replace_all(cell.text)

    # Metadata tables.
    if len(doc.tables) > 2:
        for cell in doc.tables[0].rows[0].cells:
            pass
        for row in doc.tables[0].rows:
            for cell in row.cells:
                if "v1.0" not in cell.text and "v2.0" in cell.text:
                    set_cell(cell, cell.text.replace("v2.0", "v1.0"))
        for row in doc.tables[1].rows:
            for cell in row.cells:
                if "v2.0" in cell.text or "v1.5" in cell.text:
                    set_cell(cell, cell.text.replace("v2.0", "v1.0").replace("v1.5", "后续版本"))
        for row in doc.tables[2].rows:
            for cell in row.cells:
                if "v2.0" in cell.text or "产品规划稿" in cell.text:
                    set_cell(cell, cell.text.replace("v2.0", "v1.0").replace("产品规划稿，待评审", "正式版，以当前实现为准"))

    # Replace the roadmap with a current-version statement while retaining the source table style.
    for table in doc.tables:
        if not table.rows:
            continue
        header = " / ".join(cell.text for cell in table.rows[0].cells)
        if "阶段" in header and "成功标志" in header:
            table.rows[1].cells[0].text = "当前正式版"
            table.rows[1].cells[1].text = "完成可信求职决策闭环"
            table.rows[1].cells[2].text = "冷启动、画像确认、JD 导入、职位分析、候选库、面试中心、材料、人工投递、结果记录、归档、统计与本地数据治理"
            table.rows[1].cells[3].text = "用户能够从资料建档开始，完成职位判断、人工投递、面试准备和结果复盘"
            while len(table.rows) > 2:
                table._tbl.remove(table.rows[-1]._tr)


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    copy2(SOURCE, OUTPUT)
    doc = Document(OUTPUT)
    update_paragraphs(doc)
    update_tables(doc)
    for paragraph in doc.paragraphs:
        if "2.0" in paragraph.text or "3.0" in paragraph.text:
            paragraph.text = replace_all(paragraph.text)
    doc.core_properties.title = "JobPilot AI 产品需求文档 PRD v1.0"
    doc.core_properties.subject = "JobPilot AI 正式版产品需求"
    doc.core_properties.comments = "以当前正式版 v1.0 实现为准"
    doc.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    main()
