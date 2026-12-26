export function intent(question) {
  const q = question.trim()
  if (
    /(?:可以|有|支持|能|会)(?:直接|自主)?(?:联网|上网)(?:搜索|功能|能力|查资料|了)*[吗么嘛]?([？?。]*)$/.test(
      q,
    )
  )
    return null
  if (/(?:不用|不要|别|禁止|无需|不必|不许)(?:再)?(?:上网|联网|搜索|搜|查网)/.test(q)) return null
  const explicit =
    /(?:上网|联网|全网|搜一下|搜一搜|帮我查一下|查一下官网|搜索|查一下网上|网上查|网上搜|帮我搜|^搜|^\/web\s)/i.test(
      q,
    )
  const news =
    /新闻|热点|热搜|时事|头条|最新动态|最新消息|新鲜事|资讯|新发布|有什么大事|发生了什么/.test(q)
  const recent = /今天|今日|刚刚|最近|最新|这几天|近.{1,3}天|本周/.test(q)
  const local = /我的|我们|本地|作品|账号|选题|完播|收藏|播放|粉丝|候选|受众|私信|资料库/.test(q)
  if (
    !explicit &&
    !news &&
    !(recent && !local && /AI|人工智能|科技|发布|模型|价格|行情|版本|上线|更新/i.test(q))
  )
    return null
  if (local && !/新闻|热点|热搜|资讯|联网|上网|全网/.test(q)) return null
  const query = q
    .replace(
      /^(?:请|麻烦|帮我|给我|你)?(?:用|通过)?(?:联网|上网|全网|在网上)?(?:查一下|查一查|搜一下|搜一搜|搜索一下|搜索|查询|查|搜|看看|找找|找一下)?/,
      '',
    )
    .trim()
  return { query: query || q }
}
export const offlineMessage = '网页搜索未开启，可以问我本地作品和选题，或重启新版服务使用官方联网搜索。'
