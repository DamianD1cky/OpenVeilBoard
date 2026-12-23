import {
  mergeCainIdCardIntoCoreData,
  type CainBlasphemyId,
  type CainCardVariant,
  type CainCategory,
} from "./cainIdCard.ts";
import {
  DEFAULT_COC_STAMPS,
  mergeCocIdCardIntoCoreData,
  type CocIdCardDraft,
} from "./cocIdCard.ts";
import { cloneCocDossier } from "./cocDossier.ts";
import {
  cloneCityOfMistDossier,
  mergeCityOfMistDossierIntoCoreData,
  type CityOfMistDossierData,
} from "./cityOfMistDossier.ts";
import type {
  CreateSheetInput,
  DossierSystemId,
  GenericAttributesModule,
  SheetCoreData,
  SheetEnvelope,
} from "./types.ts";

export const VAN_HELSING_PRESET_KEY = "van-helsing-cain-v1";
export const VAN_HELSING_PORTRAIT_URL = "/portraits/van-helsing.webp";
export const THESEUS_PRESET_ID = "theseus-cain-v1";
export const THESEUS_PORTRAIT_URL = "/portraits/theseus.webp";
export const JIM_PRESET_ID = "jim-cain-v1";
export const JIM_PORTRAIT_URL = "/portraits/jim.webp";
export const LAKELONG_PRESET_ID = "lakelong-cain-v1";
export const HARVEY_WALTERS_PRESET_ID = "harvey-walters-coc-v1";
export const CLARA_LIN_PRESET_ID = "clara-lin-coc-v1";
export const LANCE_SULLIVAN_PRESET_ID = "lance-sullivan-com-v1";
export const SHEN_ZHIWEI_PRESET_ID = "shen-zhiwei-com-v1";

export interface CharacterCardPresetOption {
  id: string;
  label: string;
  buildInput: () => CreateSheetInput;
}

export interface CharacterDossierPresetOption {
  id: string;
  label: string;
  system: DossierSystemId;
  summary: string;
  buildInput: () => CreateSheetInput;
}

interface CainExorcistPresetSpec {
  slug: string;
  presetKey: string;
  name: string;
  latinName: string;
  xid: string;
  portraitUrl: string | null;
  intro: string;
  category: CainCategory;
  blasphemy: CainBlasphemyId;
  agenda: string;
  stressMax: number;
}

interface CocInvestigatorPresetSpec {
  presetKey: string;
  name: string;
  subtitle: string;
  xid: string;
  intro: string;
  issuedStyles: readonly ("coc-1920s" | "coc-modern")[];
  cocDraft: Omit<CocIdCardDraft, "enabled">;
}

interface CityOfMistPresetSpec {
  presetKey: string;
  name: string;
  subtitle: string;
  xid: string;
  intro: string;
  dossier: CityOfMistDossierData;
}

const LANCE_SULLIVAN_SPEC: CityOfMistPresetSpec = {
  presetKey: LANCE_SULLIVAN_PRESET_ID,
  name: "兰斯·沙利文",
  subtitle: "《城市先驱报》调查记者 · 接触者",
  xid: "MIST-0097",
  intro:
    "【迷雾之城规则书示范断层者 p.38 / p.97–99】四十多岁的老派调查记者，自湖畔道暴洪夺走一切后一直报道失踪者故事。体内觉醒唐·吉诃德的神法，能以想象幻化出幽灵盔甲与荣誉之矛，与脚踏实地的摄影搭档桑切斯并肩穿行在迷雾笼罩的街区。",
  dossier: {
    archiveNo: "2026-097",
    alias: "LANCE SULLIVAN // @HERALD_PRESS",
    mythosConcept: "唐·吉诃德（幻想骑士与落难少女的守护者）",
    logosConcept: "《城市先驱报》老派调查记者",
    crewName: "湖畔道失踪调查组",
    quote: "“这个街区的人们理应知道——就算全城都在装睡。”",
    favs: "午夜热美式、破旧皮夹克、老式打字机、与桑切斯的争辩",
    dislikes: "封口令、对失踪案装聋作哑的市政厅、现实冰冷的铁拳",
    others: "长期追踪湖畔道沉没社区旧档案；暗中寻找被称为“杜尔西内娅”的神秘人物。",
    buildUp: 1,
    evolutionMoments: [],
    nemeses: [],
    themes: [
      {
        id: "sullivan-bastion",
        category: "mythos",
        type: "bastion",
        title: "幻想骑士",
        statement: "谁是我的杜尔西内娅？",
        attention: 1,
        decay: 0,
        powerTags: [
          { id: "sul-b-1", text: "幽灵盔甲", burned: false, broad: false },
          { id: "sul-b-2", text: "一个配套的盾牌", burned: false, broad: false },
          { id: "sul-b-3", text: "荣誉之矛", burned: false, broad: false },
          { id: "sul-b-4", text: "以爱之名", burned: false, broad: false },
        ],
        weaknessTags: [
          { id: "sul-bw-1", text: "谵妄", invoked: false },
          { id: "sul-bw-2", text: "现实会伤人", invoked: false },
        ],
        improvements: [],
        flipside: "陷入彻底的浪漫妄想，与现实彻底脱节",
      },
      {
        id: "sullivan-routine",
        category: "logos",
        type: "routine",
        title: "搜寻失踪者",
        statement: "这个街区的人们理应知道。",
        attention: 0,
        decay: 0,
        powerTags: [
          { id: "sul-r-1", text: "调查记者", burned: false, broad: false },
          { id: "sul-r-2", text: "开锁", burned: false, broad: false },
          { id: "sul-r-3", text: "对受害者感到悲伤", burned: false, broad: false },
        ],
        weaknessTags: [{ id: "sul-rw-1", text: "不情愿的证人", invoked: false }],
        improvements: [],
        flipside: "为了独家猛料隐瞒真相",
      },
      {
        id: "sullivan-relationship",
        category: "logos",
        type: "defining_relationship",
        title: "我的桑丘·潘沙",
        statement: "如果不是因为他，我已经死了。",
        attention: 0,
        decay: 0,
        powerTags: [
          { id: "sul-rel-1", text: "永远的救星", burned: false, broad: false },
          { id: "sul-rel-2", text: "检查现实", burned: false, broad: false },
          { id: "sul-rel-3", text: "不可打断的长篇演说", burned: false, broad: false },
        ],
        weaknessTags: [{ id: "sul-relw-1", text: "无视他的警告", invoked: false }],
        improvements: [],
        flipside: "怀疑亚历杭德罗·桑切斯背叛了自己",
      },
      {
        id: "sullivan-possessions",
        category: "logos",
        type: "possessions",
        title: "复古叛逆者",
        statement: "我相信好的、久经考验的装备。",
        attention: 0,
        decay: 0,
        powerTags: [
          { id: "sul-p-1", text: "一辆破旧的野马车", burned: false, broad: true },
          { id: "sul-p-2", text: "一件破旧的皮夹克", burned: false, broad: false },
          { id: "sul-p-3", text: "一把锯短的猎枪", burned: false, broad: false },
        ],
        weaknessTags: [{ id: "sul-pw-1", text: "磨损", invoked: false }],
        improvements: [],
        flipside: "被旧时代执念拖垮",
      },
    ],
    statuses: [
      {
        id: "sul-st-1",
        name: "警觉敏锐",
        spectrum: "专注",
        tier: 1,
        polarity: "positive",
        temporary: true,
      },
    ],
    storyTags: [
      { id: "sul-stag-1", text: "《城市先驱报》旧记者证", ongoing: true, burned: false },
      { id: "sul-stag-2", text: "后备箱应急工具箱", ongoing: true, burned: false },
    ],
    clues: [
      {
        id: "sul-clue-1",
        count: 2,
        method: "翻查湖畔道旧报社微缩胶片",
        source: "《城市先驱报》地下档案库",
      },
    ],
    juice: [],
    crewBonds: [
      { id: "sul-bond-1", character: "桑切斯（摄影搭档）", help: 2, hurt: 0 },
    ],
    casePins: [
      {
        id: "sul-pin-1",
        code: "01",
        title: "湖畔道暴洪失踪案",
        memo: "水下残骸并非古迹，原居民记忆被迷雾大面积覆盖。",
        redacted: "旧市政排水闸口记录",
      },
      {
        id: "sul-pin-2",
        code: "02",
        title: "悲伤国王的锁链",
        memo: "看穿迷雾后所见的幻象线索，指向港口仓库旧址。",
        redacted: "幕后化身代号",
      },
      {
        id: "sul-pin-3",
        code: "03",
        title: "寻找杜尔西内娅",
        memo: "玛格·福斯与暴洪夜最后一张底片的关联尚未查明。",
        redacted: "线人匿名电话",
      },
    ],
  },
};

const SHEN_ZHIWEI_SPEC: CityOfMistPresetSpec = {
  presetKey: SHEN_ZHIWEI_PRESET_ID,
  name: "沈知微",
  subtitle: "夜班证物摄影师 · 临界者",
  xid: "MIST-2026",
  intro:
    "【迷雾之城新黑色示范档案】任职于老城区鉴证档案室的深夜摄影师，在一次暗房冲洗事故中觉醒了“白泽”的洞察神法。她用老式银盐相机记录被迷雾抹去的现场残痕，试图把城市背后若隐若现的传奇阴谋钉上自己的蓝线线索墙。",
  dossier: {
    archiveNo: "2026-001",
    alias: "SHEN ZHIWEI // @SILVER_DARKROOM",
    mythosConcept: "白泽（通晓鬼神真名与异象之兽）",
    logosConcept: "老城区警局夜班证物摄影师",
    crewName: "暗房档案局",
    quote: "“镜头不会撒谎，但迷雾总想替所有人剪掉底片。”",
    favs: "显影液气味、老城爵士电台、凌晨三点的雨街、手写编号条",
    dislikes: "无故涂黑的结案报告、强光闪瞎暗房、试图改写记忆的守门人",
    others: "右眼对高能神法残光高度敏感；随身携带蓝线卷轴与便携定影袋。",
    buildUp: 2,
    evolutionMoments: [],
    nemeses: ["老城区守门人清道夫“无面修图师”"],
    themes: [
      {
        id: "shen-divination",
        category: "mythos",
        type: "divination",
        title: "识妖之瞳",
        statement: "迷雾究竟在替谁抹除这座城的记忆？",
        attention: 2,
        decay: 0,
        powerTags: [
          { id: "sh-d-1", text: "显影异常残痕", burned: false, broad: true },
          { id: "sh-d-2", text: "辨识传奇真名", burned: false, broad: false },
          { id: "sh-d-3", text: "读出证物残留情绪", burned: false, broad: false },
        ],
        weaknessTags: [{ id: "sh-dw-1", text: "直视深渊的偏头痛", invoked: false }],
        improvements: ["迷雾滤镜：调查神法痕迹时可额外追问一条因果关联"],
        flipside: "沉迷揭露全城真相，彻底抛弃凡人身份",
      },
      {
        id: "shen-relic",
        category: "mythos",
        type: "relic",
        title: "白泽银盐暗匣",
        statement: "这台旧相机为何总能拍出尚未发生的凶案？",
        attention: 1,
        decay: 1,
        powerTags: [
          { id: "sh-r-1", text: "定格幻象真身", burned: false, broad: false },
          { id: "sh-r-2", text: "闪光灯破雾震慑", burned: false, broad: false },
          { id: "sh-r-3", text: "银盐底片封存低语", burned: false, broad: false },
        ],
        weaknessTags: [{ id: "sh-rw-1", text: "特种胶卷极易过曝", invoked: false }],
        improvements: [],
        flipside: "被相机中的预兆图像吞噬判断力",
      },
      {
        id: "shen-routine",
        category: "logos",
        type: "routine",
        title: "夜班证物档案室",
        statement: "在真相显影之前，绝不合上档案夹。",
        attention: 1,
        decay: 0,
        powerTags: [
          { id: "sh-rt-1", text: "犯罪现场微距摄影", burned: false, broad: false },
          { id: "sh-rt-2", text: "鉴证档案室夜间权限", burned: false, broad: false },
          { id: "sh-rt-3", text: "暗房化学显影还原", burned: false, broad: false },
        ],
        weaknessTags: [{ id: "sh-rtw-1", text: "长期失眠与熬夜透支", invoked: false }],
        improvements: [],
        flipside: "因违规调档被彻底革职",
      },
      {
        id: "shen-mission",
        category: "logos",
        type: "mission",
        title: "第七号失踪胶卷",
        statement: "凡是被涂黑的名字，都值得被重新拼回墙上。",
        attention: 0,
        decay: 0,
        powerTags: [
          { id: "sh-m-1", text: "蓝线案件墙推演", burned: false, broad: false },
          { id: "sh-m-2", text: "地下冲印店线人网", burned: false, broad: false },
          { id: "sh-m-3", text: "不动声色套话", burned: false, broad: false },
        ],
        weaknessTags: [{ id: "sh-mw-1", text: "拒不撤退的固执", invoked: false }],
        improvements: [],
        flipside: "彻底放弃追查第七号胶卷",
      },
    ],
    statuses: [
      {
        id: "sh-st-1",
        name: "暗房准备充分",
        spectrum: "优势",
        tier: 2,
        polarity: "positive",
        temporary: false,
      },
      {
        id: "sh-st-2",
        name: "失眠疲惫",
        spectrum: "疲劳",
        tier: 1,
        polarity: "negative",
        temporary: false,
      },
    ],
    storyTags: [
      { id: "sh-stag-1", text: "备用红外显影胶卷", ongoing: true, burned: false },
      { id: "sh-stag-2", text: "老城区警局临时通行证", ongoing: true, burned: false },
    ],
    clues: [
      {
        id: "sh-clue-1",
        count: 2,
        method: "紫外暗房复检机械鸟坠楼底片",
        source: "鉴证科封存证物袋 #041",
      },
    ],
    juice: [
      {
        id: "sh-juice-1",
        count: 1,
        method: "提前布置现场广角快门陷阱",
      },
    ],
    crewBonds: [
      { id: "sh-bond-1", character: "兰斯·沙利文", help: 1, hurt: 0 },
      { id: "sh-bond-2", character: "典当行老周", help: 0, hurt: 1 },
    ],
    casePins: [
      {
        id: "sh-pin-1",
        code: "01",
        title: "机械鸟坠楼疑案",
        memo: "底片边缘出现不属于现场的金属羽影与赌场筹码反光。",
        redacted: "K9 介入时间 02:14",
      },
      {
        id: "sh-pin-2",
        code: "02",
        title: "第七号失踪胶卷",
        memo: "原档案员于雨夜离职，仅留下一张被剪去半边的合照。",
        redacted: "审批签字人",
      },
      {
        id: "sh-pin-3",
        code: "03",
        title: "码头黑雾异变",
        memo: "工业区迷雾功率骤降，三名目击者同时患上记忆断层。",
        redacted: "安布罗西亚批号",
      },
      {
        id: "sh-pin-4",
        code: "04",
        title: "典当行匿名委托",
        memo: "信封内附带一张尚未拍摄过的天台现场银盐印相。",
        redacted: "幕后委托人代号",
      },
    ],
  },
};

function buildCityOfMistDossierInput(
  spec: CityOfMistPresetSpec,
  now = new Date().toISOString(),
): CreateSheetInput {
  const base: SheetCoreData = {
    subtitle: spec.subtitle,
    intro: spec.intro,
    xid: spec.xid,
    dossierSystem: "city_of_mist",
    issuedCards: [
      {
        cardId: "generic",
        style: "generic",
        issuedAt: now,
      },
    ],
  };
  const coreData = mergeCityOfMistDossierIntoCoreData(
    base,
    "pc",
    cloneCityOfMistDossier(spec.dossier),
  );
  return {
    kind: "pc",
    name: spec.name,
    visibility: "revealed",
    coreData,
    modules: {},
  };
}

export function buildLanceSullivanDossierInput(): CreateSheetInput {
  return buildCityOfMistDossierInput(LANCE_SULLIVAN_SPEC);
}

export function buildShenZhiweiDossierInput(): CreateSheetInput {
  return buildCityOfMistDossierInput(SHEN_ZHIWEI_SPEC);
}

const HARVEY_WALTERS_SPEC: CocInvestigatorPresetSpec = {
  presetKey: HARVEY_WALTERS_PRESET_ID,
  name: "哈维·沃尔特",
  subtitle: "1920s 记者 · 迷之杂志社",
  xid: "ARK-1920",
  intro:
    "【CoC 7e 规则书示范调查员】1920 年代纽约新闻记者，供职于《迷之杂志社》，热衷追查超自然传闻与古老遗物。自小受西奥多叔叔的考古执念熏陶，总想证明自己比陷入疯狂的叔叔更出色。",
  issuedStyles: ["coc-1920s"],
  cocDraft: {
    era: "1920s",
    latinName: "HARVEY WALTERS",
    occupation: "记者 · JOURNALIST",
    age: 42,
    genderOrPronoun: "男 / MALE",
    residence: "纽约 · NEW YORK, NY",
    stats: {
      str: 20,
      con: 70,
      dex: 55,
      int: 85,
      siz: 80,
      pow: 45,
      app: 80,
      edu: 84,
    },
    mythos: 0,
    luck: 45,
    hpCurrent: 15,
    mpCurrent: 9,
    sanCurrent: 45,
    stamps: { ...DEFAULT_COC_STAMPS },
    dossier: {
      birthplace: "纽约 · NEW YORK, NY",
      creditRating: 41,
      assetsNotes:
        "中等价位纽约公寓租约、书房藏书与西奥多叔叔留下的古代文物；日常省吃俭用，偶尔打出租车（未购置汽车）。",
      skills: [
        { id: "library_use", name: "图书馆使用", base: 20, value: 75, checked: false },
        { id: "history", name: "历史", base: 5, value: 70, checked: false },
        { id: "spot_hidden", name: "侦查", base: 25, value: 65, checked: false },
        { id: "psychology", name: "心理学", base: 10, value: 65, checked: false },
        { id: "persuade", name: "说服", base: 10, value: 60, checked: false },
        { id: "fast_talk", name: "话术", base: 5, value: 55, checked: false },
        { id: "art_photography", name: "艺术与手艺（摄影）", base: 5, value: 55, checked: false },
        { id: "archaeology", name: "考古学", base: 1, value: 50, checked: false },
        { id: "listen", name: "聆听", base: 20, value: 50, checked: false },
        { id: "occult", name: "神秘学", base: 5, value: 45, checked: false },
        { id: "charm", name: "取悦", base: 15, value: 45, checked: false },
        { id: "language_latin", name: "语言（拉丁语）", base: 1, value: 35, checked: false },
        { id: "stealth", name: "潜行", base: 20, value: 35, checked: false },
      ],
      weapons: [
        {
          id: "brawl",
          name: "徒手格斗（斗殴）",
          skillName: "格斗（斗殴）",
          skillValue: 25,
          damage: "1D3+DB",
          range: "接触",
          attacks: "1",
          ammo: "—",
          malfunction: "—",
        },
      ],
      background: {
        personalDescription: "英俊，衣着得体，但因常年伏案阅读而略显富态。",
        ideology: "相信命运，总会留心生活中隐藏的预示与征兆。",
        significantPeople:
          "西奥多叔叔——激发起哈维对考古学爱好之人。西奥多因自己的执念陷入疯狂，而哈维誓要证明自己比他更优秀。",
        meaningfulLocations: "家中二楼的书房。",
        treasuredPossessions: "曾属于西奥多叔叔的古代文物，现珍藏于哈维的书房中。",
        traits: "有女人缘，健谈而具绅士风度。",
        keyConnection: "significantPeople",
      },
      injuriesScars: "",
      phobiasManias: "",
      mythosTomesSpells: "尚无直接持有的神话典籍，但书房里堆满西奥多叔叔留下的剪报与手记。",
      encounters: "",
      gear: "记者采访笔记本、自来水钢笔、幸运硬币、记者证、便携折叠相机。",
      fellowInvestigators: "",
    },
  },
};

const CLARA_LIN_SPEC: CocInvestigatorPresetSpec = {
  presetKey: CLARA_LIN_PRESET_ID,
  name: "林婉清",
  subtitle: "现代法医顾问 · 外勤特聘",
  xid: "MOD-7029",
  intro:
    "【CoC 7e 现代调查员】金县法医中心特聘病理顾问，常受警方与隐秘部门委托复检死因异常的遗体。习惯以实证科学与冷静解剖直面难以解释的血肉异变。",
  issuedStyles: ["coc-modern"],
  cocDraft: {
    era: "modern",
    latinName: "DR. CLARA LIN",
    occupation: "法医顾问 · FORENSIC PATHOLOGIST",
    age: 29,
    genderOrPronoun: "女 / SHE・HER",
    residence: "西雅图 · SEATTLE, WA",
    stats: {
      str: 45,
      con: 55,
      dex: 65,
      int: 85,
      siz: 55,
      pow: 70,
      app: 65,
      edu: 85,
    },
    mythos: 4,
    luck: 60,
    hpCurrent: 11,
    mpCurrent: 14,
    sanCurrent: 66,
    stamps: { ...DEFAULT_COC_STAMPS },
    dossier: {
      birthplace: "旧金山 · SAN FRANCISCO, CA",
      creditRating: 55,
      assetsNotes: "西雅图国会山区公寓、私人法医文献库及日常混动 SUV。",
      skills: [
        { id: "medicine", name: "医学", base: 1, value: 80, checked: false },
        { id: "science_forensics", name: "科学（法医学）", base: 1, value: 75, checked: false },
        { id: "first_aid", name: "急救", base: 30, value: 70, checked: false },
        { id: "science_biology", name: "科学（生物学）", base: 1, value: 65, checked: false },
        { id: "spot_hidden", name: "侦查", base: 25, value: 65, checked: false },
        { id: "computer_use", name: "计算机使用", base: 5, value: 60, checked: false },
        { id: "library_use", name: "图书馆使用", base: 20, value: 60, checked: false },
        { id: "psychology", name: "心理学", base: 10, value: 50, checked: false },
        { id: "persuade", name: "说服", base: 10, value: 45, checked: false },
        { id: "drive_auto", name: "汽车驾驶", base: 20, value: 40, checked: false },
      ],
      weapons: [
        {
          id: "brawl",
          name: "徒手防身（斗殴）",
          skillName: "格斗（斗殴）",
          skillValue: 25,
          damage: "1D3+DB",
          range: "接触",
          attacks: "1",
          ammo: "—",
          malfunction: "—",
        },
        {
          id: "scalpel",
          name: "便携解剖刀",
          skillName: "格斗（斗殴）",
          skillValue: 25,
          damage: "1D4+DB",
          range: "接触",
          attacks: "1",
          ammo: "—",
          malfunction: "—",
        },
      ],
      background: {
        personalDescription: "利落短发，戴无框眼镜，白大褂与深灰风衣打理得一丝不苟。",
        ideology: "任何诡异表象背后都有物理、化学或生物学层面的痕迹可循。",
        significantPeople: "妹妹林婉宁（急诊科护士，是她维持正常人生活锚点的唯一倾诉对象）。",
        meaningfulLocations: "金县法医中心 3 号解剖室与港口边的深夜咖啡馆。",
        treasuredPossessions: "母亲遗留的机械秒表，每次现场勘验都带在身旁。",
        traits: "冷静克制、有轻微洁癖，却对异常生物样本怀有危险的求知欲。",
        keyConnection: "significantPeople",
      },
      injuriesScars: "",
      phobiasManias: "",
      mythosTomesSpells: "加密平板中保存着一份无法匹配任何已知物种的组织测序档案。",
      encounters: "在太平间复检过一具内脏呈非欧几里得对称排列的失踪船员遗体。",
      gear: "便携法医勘验箱、紫外勘察灯、一次性证物袋、加密笔记本电脑、强光手电、急救包。",
      fellowInvestigators: "",
    },
  },
};

function buildCocInvestigatorDossierInput(
  spec: CocInvestigatorPresetSpec,
  now = new Date().toISOString(),
): CreateSheetInput {
  const base: SheetCoreData = {
    subtitle: spec.subtitle,
    intro: spec.intro,
    xid: spec.xid,
    dossierSystem: "coc",
    issuedCards: spec.issuedStyles.map((style) => ({
      cardId: style,
      style,
      issuedAt: now,
    })),
  };
  const coreData = mergeCocIdCardIntoCoreData(base, "pc", {
    enabled: true,
    ...spec.cocDraft,
    stats: { ...spec.cocDraft.stats },
    stamps: { ...spec.cocDraft.stamps },
    dossier: spec.cocDraft.dossier
      ? cloneCocDossier(spec.cocDraft.dossier)
      : undefined,
  });
  return {
    kind: "pc",
    name: spec.name,
    visibility: "revealed",
    coreData,
    modules: {},
  };
}

export function buildHarveyWaltersDossierInput(): CreateSheetInput {
  return buildCocInvestigatorDossierInput(HARVEY_WALTERS_SPEC);
}

export function buildClaraLinDossierInput(): CreateSheetInput {
  return buildCocInvestigatorDossierInput(CLARA_LIN_SPEC);
}

const VAN_HELSING_SPEC: CainExorcistPresetSpec = {
  slug: "van-helsing",
  presetKey: VAN_HELSING_PRESET_KEY,
  name: "范海辛",
  latinName: "VAN HELSING",
  xid: "X-6767",
  portraitUrl: VAN_HELSING_PORTRAIT_URL,
  intro:
    "【往日不再】驱魔人档案｜性别：男 · 身高：187cm · 体重：79kg · 发色：black · 眼睛：blue · 目光炯炯。",
  category: "I",
  blasphemy: "tension",
  agenda: "独行者 LONER",
  stressMax: 6,
};

const THESEUS_SPEC: CainExorcistPresetSpec = {
  slug: "theseus",
  presetKey: THESEUS_PRESET_ID,
  name: "忒修斯",
  latinName: "THESEUS",
  xid: "X-1754",
  portraitUrl: THESEUS_PORTRAIT_URL,
  intro:
    "【往日不再】驱魔人档案｜性别：男 · 身高：182cm · 体重：75kg · 发色：黑色 · 眼睛：绿色。",
  category: "III",
  blasphemy: "vector",
  agenda: "",
  stressMax: 6,
};

const JIM_SPEC: CainExorcistPresetSpec = {
  slug: "jim",
  presetKey: JIM_PRESET_ID,
  name: "吉姆",
  latinName: "JIM",
  xid: "X-0916",
  portraitUrl: JIM_PORTRAIT_URL,
  intro:
    "【往日不再】驱魔人档案｜性别：女 · 身高：173cm · 体重：59kg · 发色：黑色 · 眼睛：浅红色。",
  category: "III",
  blasphemy: "whisper",
  agenda: "",
  stressMax: 7,
};

const LAKELONG_SPEC: CainExorcistPresetSpec = {
  slug: "lakelong",
  presetKey: LAKELONG_PRESET_ID,
  name: "拉克隆",
  latinName: "",
  xid: "X-7777",
  portraitUrl: null,
  intro:
    "【往日不再】驱魔人档案｜性别：男 · 身高：186cm · 体重：102kg · 发色：黑夹灰 · 眼睛：琥珀色。",
  category: "III",
  blasphemy: "gate",
  agenda: "",
  stressMax: 6,
};

function buildCainExorcistModules(stressMax: number): {
  generic_attributes: GenericAttributesModule;
} {
  return {
    generic_attributes: {
      items: {
        stress: {
          id: "stress",
          name: "压力",
          value: 0,
          max: stressMax,
          sortOrder: 0,
          v: 1,
        },
        harm: {
          id: "harm",
          name: "损伤",
          value: 0,
          sortOrder: 1,
          v: 1,
        },
        affliction_1: {
          id: "affliction_1",
          name: "困境 I",
          value: 0,
          max: 3,
          sortOrder: 2,
          v: 1,
        },
        affliction_2: {
          id: "affliction_2",
          name: "困境 II",
          value: 0,
          max: 3,
          sortOrder: 3,
          v: 1,
        },
        affliction_3: {
          id: "affliction_3",
          name: "困境 III",
          value: 0,
          max: 3,
          sortOrder: 4,
          v: 1,
        },
      },
    },
  };
}

function buildCainExorcistCoreData(
  spec: CainExorcistPresetSpec,
  variant: CainCardVariant,
  issuedStyles: readonly ("cain-classic" | "cain-obsidian")[] = [
    variant === "obsidian" ? "cain-obsidian" : "cain-classic",
  ],
  now = new Date().toISOString(),
): SheetCoreData {
  const base: SheetCoreData = {
    subtitle: "驱魔人 · 城堡部认证",
    intro: spec.intro,
    xid: spec.xid,
    dossierSystem: "cain",
    issuedCards: issuedStyles.map((style) => ({
      cardId: style,
      style,
      issuedAt: now,
    })),
    ...(spec.portraitUrl ? { builtinPortraitUrl: spec.portraitUrl } : {}),
  };
  return mergeCainIdCardIntoCoreData(base, "pc", {
    enabled: true,
    variant,
    category: spec.category,
    blasphemy: spec.blasphemy,
    agenda: spec.agenda,
    latinName: spec.latinName,
  });
}

function buildCainExorcistDossierInput(
  spec: CainExorcistPresetSpec,
  now = new Date().toISOString(),
): CreateSheetInput {
  return {
    kind: "pc",
    name: spec.name,
    visibility: "revealed",
    coreData: buildCainExorcistCoreData(
      spec,
      "classic",
      ["cain-classic", "cain-obsidian"],
      now,
    ),
    modules: buildCainExorcistModules(spec.stressMax),
  };
}

function buildCainExorcistCreateInput(
  spec: CainExorcistPresetSpec,
  variant: CainCardVariant,
): CreateSheetInput {
  return {
    kind: "pc",
    name: spec.name,
    visibility: "revealed",
    coreData: buildCainExorcistCoreData(spec, variant),
    modules: buildCainExorcistModules(spec.stressMax),
  };
}

function buildCainExorcistDemoSheets(
  spec: CainExorcistPresetSpec,
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return [
    {
      id: `demo-pc-${spec.slug}-${campaignId}`,
      campaignId,
      kind: "pc",
      ownerUserId: null,
      visibility: "revealed",
      schemaVersion: 1,
      name: spec.name,
      portraitPath: null,
      portraitUrl: null,
      coreData: buildCainExorcistCoreData(
        spec,
        "classic",
        ["cain-classic", "cain-obsidian"],
        now,
      ),
      modules: buildCainExorcistModules(spec.stressMax),
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildVanHelsingCreateInput(
  variant: CainCardVariant,
): CreateSheetInput {
  return buildCainExorcistCreateInput(VAN_HELSING_SPEC, variant);
}

export function buildVanHelsingDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(VAN_HELSING_SPEC, campaignId, now);
}

export function buildTheseusCreateInput(
  variant: CainCardVariant,
): CreateSheetInput {
  return buildCainExorcistCreateInput(THESEUS_SPEC, variant);
}

export function buildTheseusDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(THESEUS_SPEC, campaignId, now);
}

export function buildJimCreateInput(variant: CainCardVariant): CreateSheetInput {
  return buildCainExorcistCreateInput(JIM_SPEC, variant);
}

export function buildJimDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(JIM_SPEC, campaignId, now);
}

export function buildLakelongCreateInput(
  variant: CainCardVariant,
): CreateSheetInput {
  return buildCainExorcistCreateInput(LAKELONG_SPEC, variant);
}

export function buildLakelongDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(LAKELONG_SPEC, campaignId, now);
}

export const DEMO_PRESET_SEEDS = [
  {
    key: VAN_HELSING_PRESET_KEY,
    slug: VAN_HELSING_SPEC.slug,
    buildSheets: buildVanHelsingDemoSheets,
  },
  {
    key: THESEUS_PRESET_ID,
    slug: THESEUS_SPEC.slug,
    buildSheets: buildTheseusDemoSheets,
  },
  {
    key: JIM_PRESET_ID,
    slug: JIM_SPEC.slug,
    buildSheets: buildJimDemoSheets,
  },
  {
    key: LAKELONG_PRESET_ID,
    slug: LAKELONG_SPEC.slug,
    buildSheets: buildLakelongDemoSheets,
  },
] as const;

export const CHARACTER_DOSSIER_PRESETS: readonly CharacterDossierPresetOption[] = [
  {
    id: "lance-sullivan-com-dossier",
    label: "兰斯·沙利文",
    system: "city_of_mist",
    summary: "接触者 1M:3L · 规则书示范断层者（唐·吉诃德 / 记者）",
    buildInput: () => buildCityOfMistDossierInput(LANCE_SULLIVAN_SPEC),
  },
  {
    id: "shen-zhiwei-com-dossier",
    label: "沈知微",
    system: "city_of_mist",
    summary: "临界者 2M:2L · 白泽×夜班证物摄影师 · 完整蓝线案件墙",
    buildInput: () => buildCityOfMistDossierInput(SHEN_ZHIWEI_SPEC),
  },
  {
    id: "harvey-walters-coc-dossier",
    label: "哈维·沃尔特",
    system: "coc",
    summary: "1920s 记者 · 规则书示范调查员 · 含1920s证",
    buildInput: () => buildCocInvestigatorDossierInput(HARVEY_WALTERS_SPEC),
  },
  {
    id: "clara-lin-coc-dossier",
    label: "林婉清",
    system: "coc",
    summary: "现代法医顾问 · 完整技能/资产/背景 · 含现代局证",
    buildInput: () => buildCocInvestigatorDossierInput(CLARA_LIN_SPEC),
  },
  {
    id: "van-helsing-dossier",
    label: "范海辛",
    system: "cain",
    summary: "CAT I · 张力 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(VAN_HELSING_SPEC),
  },
  {
    id: "theseus-dossier",
    label: "忒修斯",
    system: "cain",
    summary: "CAT III · 矢量 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(THESEUS_SPEC),
  },
  {
    id: "jim-dossier",
    label: "吉姆",
    system: "cain",
    summary: "CAT III · 低语 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(JIM_SPEC),
  },
  {
    id: "lakelong-dossier",
    label: "拉克隆",
    system: "cain",
    summary: "CAT III · 门 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(LAKELONG_SPEC),
  },
];

export const CHARACTER_CARD_PRESETS: readonly CharacterCardPresetOption[] = [
  {
    id: "van-helsing-classic",
    label: "范海辛 · CAIN 白卡",
    buildInput: () => buildVanHelsingCreateInput("classic"),
  },
  {
    id: "van-helsing-obsidian",
    label: "范海辛 · CAIN 黑卡",
    buildInput: () => buildVanHelsingCreateInput("obsidian"),
  },
  {
    id: "theseus-classic",
    label: "忒修斯 · CAIN 白卡",
    buildInput: () => buildTheseusCreateInput("classic"),
  },
  {
    id: "theseus-obsidian",
    label: "忒修斯 · CAIN 黑卡",
    buildInput: () => buildTheseusCreateInput("obsidian"),
  },
  {
    id: "jim-classic",
    label: "吉姆 · CAIN 白卡",
    buildInput: () => buildJimCreateInput("classic"),
  },
  {
    id: "jim-obsidian",
    label: "吉姆 · CAIN 黑卡",
    buildInput: () => buildJimCreateInput("obsidian"),
  },
  {
    id: "lakelong-classic",
    label: "拉克隆 · CAIN 白卡",
    buildInput: () => buildLakelongCreateInput("classic"),
  },
  {
    id: "lakelong-obsidian",
    label: "拉克隆 · CAIN 黑卡",
    buildInput: () => buildLakelongCreateInput("obsidian"),
  },
];
