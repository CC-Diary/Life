window.studioConfig = {
  question: '帮我找找下一期该拍什么选题',
  silenceMs: 1000,
  stepMs: 600,
  holdMs: 1050,
  tailMs: 1100,
}

function screenText(text) {
  return text
    .replace(/抖\s*音|dou\s*yin/gi, '某音')
    .replace(/小\s*[红紅]\s*[书書]|xiao\s*hong\s*shu|\bxhs\b|\brednote\b/gi, '某书')
}
function queryText(text) {
  return text.replaceAll('某音', '抖音').replaceAll('某书', '小红书')
}
