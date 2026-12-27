const {McpServer}=require('@modelcontextprotocol/sdk/server/mcp.js')
const {StdioServerTransport}=require('@modelcontextprotocol/sdk/server/stdio.js')
const {z}=require('zod')
const bridge=require('./src/agent/bridge')
const server=new McpServer({name:'coink',version:'1.0.0'})
const descriptions={
 join:'Register your name in a CoInk workspace before working on its canvas.',
 history:'Read the next page of public messages for your participant name.',
 status:'List current workspace, browser connection count and registered participants.',
 push:'Publish a new public message. For a response, supply to = submissionId or use coink_reply. An unaddressed push never completes a request.',
 inbox:'List open requests with separate pending and received counts. Use read for a selected submission or next for the oldest unread request.',
 standby:'Wait for a notification only. No receipt. Call coink_take with this submissionId before reading or answering. A bound recipient requires the original Codex thread environment.',
 take:'Claim this notified ID exactly once and get the snapshots. If empty, skip it. Re-arm coink_standby after answering.',
 listen:'Wait for and atomically claim ONE unread request. Returns references and images. When your host supports background tools, re-arm after answering or timeout. No automatic model calls.',
 next:'Take one unread request addressed to your participant and return its snapshots. Use its submissionId for reply, draw or resolve. Returns empty when none are pending.',
 resolve:'Mark a specific request handled outside CoInk. To link a published answer instead of duplicating it, include its messageId.',
 read:'Acknowledge a submission and return its reference and immutable PNG images.',
 reply:'Reply to one assigned submission with Markdown or LaTeX.',
 wait:'Wait for pending requests addressed to this participant, with a timeout in seconds.',
 board:'Get a board PNG, pageId, revision and associated requests. Prefer pageId or to when collaborators view different pages. Supply to = submissionId to acknowledge just that request. Origin top left, x right, y down, use the returned width and height.',
 point:'Briefly point at up to 32 [x,y] coordinates on the current board. Pass pageId and revision from board. Does not edit or acknowledge any request.',
 draw:'Append one editable group on the specified pageId. Use board first. Set to = submissionId only if this drawing answers that request. Optional key deduplicates retries. Text x,y is a baseline, 26px. Rect and ellipse use a top-left bounding box.',
 withdraw:'Withdraw only your own drawing group using its id and pageId.'
}
const point=z.tuple([z.number(),z.number()])
const style={color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),width:z.number().min(1).max(40).optional()}
const xy={x:z.number(),y:z.number()}
const shape=z.union([
 z.object({...style,type:z.enum(['line','arrow']),from:point,to:point}),
 z.object({...style,type:z.enum(['ellipse','rect']),...xy,w:z.number(),h:z.number()}),
 z.object({...style,type:z.literal('text'),...xy,text:z.string()}),
 z.object({...style,type:z.literal('stroke'),points:z.array(point)})
])
for(const [action,description] of Object.entries(descriptions)){
 const inputSchema={agent:z.string().optional(),session:z.string().default('main')}
 if(['push','board','draw'].includes(action))inputSchema.to=z.string().min(1).optional()
 if(action==='resolve')Object.assign(inputSchema,{id:z.string().min(1),messageId:z.string().min(1).optional()})
 if(action==='board')inputSchema.pageId=z.string().optional()
 if(['board','draw','withdraw'].includes(action))inputSchema.revision=z.number().int().nonnegative().optional()
 if(action==='point')Object.assign(inputSchema,{pageId:z.string(),revision:z.number().int().nonnegative(),points:z.array(z.tuple([z.number(),z.number()])).min(1).max(32)})
 if(action==='draw')Object.assign(inputSchema,{pageId:z.string(),key:z.string().optional(),label:z.string().optional(),shapes:z.array(shape).min(1).max(100)})
 if(action==='withdraw')Object.assign(inputSchema,{pageId:z.string(),id:z.string()})
 if(action==='history')inputSchema.after=z.string().optional()
 if(action==='push')inputSchema.role=z.enum(['user','assistant']).optional()
 if(['read','reply','take'].includes(action))inputSchema.id=z.string()
 if(['push','reply'].includes(action)){inputSchema.text=z.string();inputSchema.key=z.string().optional()}
 if(action==='wait'||action==='listen'||action==='standby')inputSchema.timeout=z.number().min(0).max(300).default(40)
 server.registerTool('coink_'+action,{description,inputSchema},async args=>{
  const data=await bridge(action,args)
  const {png,...meta}=data
  const content=[{type:'text',text:JSON.stringify(meta)}]
  if(png)content.push({type:'image',mimeType:'image/png',data:png})
  if(['read','next','listen','take'].includes(action))for(const p of data.pages||[])content.push({type:'image',mimeType:'image/png',data:require('fs').readFileSync(p.path,'base64')})
  return {content}
 })
}
server.connect(new StdioServerTransport())
