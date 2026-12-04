import { WorkerEntrypoint } from 'cloudflare:workers';

export { default } from './index.js';

// Pages can call this named entrypoint through a private service binding.
export class AskAiTranscriptEmail extends WorkerEntrypoint {
  async sendCopy(email, transcript, clientIp) {
    if (typeof clientIp !== 'string' || !/^[\da-f.:]{3,45}$/i.test(clientIp)) return false;
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ||
        typeof transcript !== 'string' || !transcript || transcript.length > 30000) {
      throw new Error('Invalid transcript email');
    }
    const { success } = await this.env.ASK_AI_LEAD_LIMIT.limit({ key: clientIp });
    if (!success) return false;
    await this.env.ASK_AI_EMAIL.send({
      from: this.env.ASK_AI_EMAIL_FROM,
      to: email,
      subject: 'Your Zarlent Ask AI transcript',
      text: transcript,
    });
    return true;
  }

  async sendZarlentLeadAlert(subject, text, replyTo) {
    if (typeof subject !== 'string' || !subject.trim() || typeof text !== 'string' || !text.trim()) {
      throw new Error('Invalid Zarlent lead alert');
    }
    const msg = {
      from: { name: 'Zarlent Agent', email: 'agent@alerts.zarlent.com' },
      to: 'rmiller@zavient.com',
      subject: subject.trim().slice(0, 200),
      text: text.slice(0, 30000),
    };
    if (typeof replyTo === 'string' && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(replyTo.trim())) {
      msg.replyTo = replyTo.trim();
    }
    await this.env.TRACKING_EMAIL.send(msg);
    return true;
  }
}
