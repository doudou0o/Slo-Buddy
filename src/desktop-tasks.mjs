import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const taskStates = new Set(['completed', 'waiting_user', 'failed']);
function scopeKey(context) {
  return JSON.stringify([context.scope.app, context.scope.chat, context.scope.topic || '', context.senderId]);
}
function requireOwner(context) {
  if (context.owner !== true || context.scheduled || context.senderType === 'bot') {
    throw Error('桌面委托仅接受已配对所有者的即时请求');
  }
}
function writeJson(file, value) {
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), {mode: 0o600});
  fs.renameSync(temp, file);
}
export class DesktopTasks {
  constructor(root, {dispatch = async (thread, prompt) => {
    const {stdout} = await exec('/opt/homebrew/bin/codex', ['queue', '--thread', thread, '--message', prompt], {
      timeout: 30000, maxBuffer: 64000
    });
    if (!stdout.includes('Queued message')) throw Error('未收到 Codex 入队回执');
    return stdout.trim();
  }} = {}) {
    this.dir = path.join(root, '.private', 'desktop-tasks');
    this.configFile = path.join(root, '.private', 'desktop-bridge.json');
    this.dispatch = dispatch;
    this.queue = Promise.resolve();
    fs.mkdirSync(this.dir, {recursive: true, mode: 0o700});
  }
  run(context, action, args) {
    requireOwner(context);
    // Serialize submission and status reads so a retry cannot dispatch the same source twice.
    const result = this.queue.then(() => action === 'submit' ? this.submit(context, args) : action === 'status' ? this.status(context, args.id) : Promise.reject(Error('未知桌面任务动作')));
    this.queue = result.catch(() => {});
    return result;
  }
  async submit(context, {request, task_key = 'desktop'}) {
    if (typeof request !== 'string' || !request.trim() || request.length > 6000) throw Error('桌面请求须为1至6000字');
    if (typeof task_key !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(task_key)) throw Error('任务标识无效');
    if (!context.sourceId) throw Error('缺少来源消息ID，无法安全重试');
    const id = crypto.createHash('sha256').update(scopeKey(context) + ':' + context.sourceId + ':' + task_key).digest('hex').slice(0, 32);
    const file = path.join(this.dir, id + '.json');
    if (fs.existsSync(file)) return this.status(context, id);
    const config = fs.existsSync(this.configFile) ? JSON.parse(fs.readFileSync(this.configFile, 'utf8')) : {};
    const thread = config.bindings?.[context.scope.app + ':' + context.scope.chat];
    if (config.enabled !== true || !/^[a-f0-9-]{36}$/.test(thread || '')) throw Error('当前会话尚未绑定桌面 Codex 聊天');
    const token = crypto.randomBytes(24).toString('hex');
    const task = {id, scope: scopeKey(context), thread, request, token, state: 'dispatching', createdAt: new Date().toISOString()};
    const resultFile = path.join(this.dir, id + '.result.json');
    const prompt = [
      'Slo 桌面任务，结果回到' + (context.scope.type === 'group' ? '原飞书群' : '所有者私聊') + '。',
      request,
      '将执行结果或需要用户接手的事项写入以下 JSON 回执，供 Slo 回传：',
      resultFile,
      JSON.stringify({id, token, status: 'completed | waiting_user | failed', summary: '结果或已读事实及限制', evidence: '一句实际观察'}),
      '回执只包含本任务结果，由 Slo 回传。'
    ].join('\n');
    writeJson(file, task);
    try {
      task.receipt = await this.dispatch(thread, prompt);
      task.state = 'queued';
    } catch {
      task.state = 'dispatch_unknown';
      task.error = '投递未确认，任务可能已入队。请核查桌面聊天，勿重复执行。';
    }
    writeJson(file, task);
    return this.status(context, id);
  }
  status(context, id) {
    if (!/^[a-f0-9]{32}$/.test(id || '')) throw Error('任务ID无效');
    const file = path.join(this.dir, id + '.json');
    if (!fs.existsSync(file)) throw Error('当前会话没有该桌面任务');
    const task = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (task.scope !== scopeKey(context)) throw Error('当前会话没有该桌面任务');
    const resultFile = path.join(this.dir, id + '.result.json');
    if (fs.existsSync(resultFile)) {
      if (fs.statSync(resultFile).size > 50000) throw Error('桌面回执过大');
      let result;
      try { result = JSON.parse(fs.readFileSync(resultFile, 'utf8')); } catch { return {id, status: task.state, notice: '回执尚未完整写入，请稍后查询'}; }
      if (result.id !== id || result.token !== task.token || !taskStates.has(result.status) ||
          typeof result.summary !== 'string' || !result.summary.trim() || result.summary.length > 12000 ||
          typeof result.evidence !== 'string' || !result.evidence.trim() || result.evidence.length > 12000) {
        throw Error('桌面回执格式或任务标识不匹配');
      }
      return {id, status: result.status, summary: result.summary, evidence: result.evidence};
    }
    return {id, status: task.state, createdAt: task.createdAt, ...(task.error ? {error: task.error} : {}),
      notice: '尚未收到执行结果。Codex 忙碌、离线或额度不足时可能停留在队列中；入队不表示完成。'};
  }
}
