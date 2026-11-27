import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';

@Injectable()
export class MailerService {
  private readonly log = new Logger('Mailer');
  private readonly resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
  private readonly from = process.env.MAIL_FROM ?? 'Plugway <plugway@lecabe.com.br>';

  async send(to: string, subject: string, text: string, html: string) {
    if (!this.resend) {
      // Sem RESEND_API_KEY (dev): o link aparece no log da api.
      this.log.warn(`RESEND_API_KEY ausente — email para ${to}: ${subject}\n${text}`);
      return;
    }
    const { error } = await this.resend.emails.send({ from: this.from, to, subject, text, html });
    if (error) this.log.error(`falha ao enviar email para ${to}: ${error.message}`);
  }

  async sendAction(to: string, subject: string, intro: string, cta: string, url: string) {
    const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#27272a;padding:24px">
<h2 style="color:#6D5EF5;margin:0 0 16px">Plugway</h2>
<p>${intro}</p>
<p><a href="${url}" style="display:inline-block;background:#6D5EF5;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${cta}</a></p>
<p style="color:#71717a;font-size:13px">Se o botão não funcionar, copie este link: ${url}</p>
<p style="color:#71717a;font-size:13px">Se você não pediu isso, ignore este email.</p></body></html>`;
    await this.send(to, subject, `${intro}\n\n${cta}: ${url}`, html);
  }
}
