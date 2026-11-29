const codes=new Set(['usage_limit_reached','subscription_sharing_usage_limit_exceeded','codex_quota_exhausted']);
export function isCodexQuotaExhausted(error){const text=typeof error==='string'?error:[error?.code,error?.message,error?.error?.code,error?.error?.message].filter(Boolean).join(' ');return [...codes].some(c=>new RegExp('\\b'+c+'\\b','i').test(text))||/you(?:'|’)ve hit your usage limit/i.test(text);}
export class CodexQuotaError extends Error {constructor(){super('Codex 当前使用额度已用完');this.name='CodexQuotaError';this.code='codex_quota_exhausted'}}
export function asQuotaError(error){return error instanceof CodexQuotaError||isCodexQuotaExhausted(error)?new CodexQuotaError():null;}
export function quotaMessage(){return 'Codex 当前额度暂时用完，恢复后才能继续。';}
