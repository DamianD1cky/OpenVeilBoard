export const DICE_FORMULA_EXAMPLES = [
  { notation: "2d20kh1", label: "优势 · 两骰取高" },
  { notation: "2d20kl1", label: "劣势 · 两骰取低" },
  { notation: "3d6kh1", label: "三骰取最高一颗" },
  { notation: "3d6kl1", label: "三骰取最低一颗" },
  { notation: "4d6kh3", label: "四骰取高三颗求和" },
  { notation: "5d10kl2", label: "五骰取低两颗求和" },
  { notation: "2d20kh1+5", label: "优势结果加 5" },
  { notation: "4d6dl1", label: "四骰去掉最低一颗" },
] as const;

export const DICE_SELECTION_HELP =
  "NdS 投 N 颗 S 面骰；khX 保留最高 X 颗，klX 保留最低 X 颗，保留多颗时求和。dlX 去掉最低 X 颗，dhX 去掉最高 X 颗；可接 +5、-2 等修正。";

export const DICE_RESULT_HELP =
  "记录中骰子数值后的 d 表示该颗被舍弃，不计入总和。";
