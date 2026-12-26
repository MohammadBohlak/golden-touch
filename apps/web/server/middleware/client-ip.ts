declare module 'h3' {
  interface H3EventContext {
    /** عنوان الزائر الموثوق. كل طلب إلى الـ API (التمرير وSSR) يحمله في x-forwarded-for */
    clientIp: string
  }
}

export default defineEventHandler((event) => {
  const { clientIpHeader } = useRuntimeConfig(event)
  const { headers, socket } = event.node.req
  const trusted = clientIpHeader ? headers[clientIpHeader.toLowerCase()] : undefined
  event.context.clientIp = resolveClientIp(trusted, socket.remoteAddress)
})
