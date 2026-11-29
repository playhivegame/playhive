import React, { useState } from 'react';
import { Check, Copy, MessageCircle, Send, Share2 } from 'lucide-react';

interface InviteShareBarProps {
  inviteUrl: string;
  title?: string;
  message: string;
  onToast?: (msg: string) => void;
}

export const InviteShareBar: React.FC<InviteShareBarProps> = ({
  inviteUrl,
  title = 'Join me on Play Hive!',
  message,
  onToast,
}) => {
  const [copied, setCopied] = useState(false);

  const fullText = message.includes(inviteUrl) ? message : `${message} ${inviteUrl}`;
  const encodedText = encodeURIComponent(fullText);
  const encodedUrl = encodeURIComponent(inviteUrl);

  const whatsappHref = `https://wa.me/?text=${encodedText}`;
  const imoHref = `imo://share?text=${encodedText}`;
  const isMobileUa =
    typeof navigator !== 'undefined' && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  const messengerHref = isMobileUa
    ? `fb-messenger://share/?link=${encodedUrl}`
    : `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`;

  const copyInviteText = (channelName?: string) => {
    navigator.clipboard?.writeText(fullText).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    if (onToast) {
      onToast(
        channelName
          ? `Invitation link copied & opening ${channelName}!`
          : 'Invitation link copied to clipboard!'
      );
    }
  };

  const handleNativeShare = async () => {
    copyInviteText();
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title,
          text: message,
          url: inviteUrl,
        });
      } catch {
        // User cancelled native share sheet; clipboard already copied
      }
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={whatsappHref}
          target="_top"
          rel="noopener noreferrer"
          onClick={() => copyInviteText('WhatsApp')}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#20BD5A] text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          WhatsApp
        </a>

        <a
          href={imoHref}
          target="_top"
          rel="noopener noreferrer"
          onClick={() => copyInviteText('IMO')}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0099FF] hover:bg-[#0086E0] text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Send className="w-4 h-4" />
          IMO
        </a>

        <a
          href={messengerHref}
          target="_top"
          rel="noopener noreferrer"
          onClick={() => copyInviteText('Messenger')}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0084FF] hover:bg-[#0073E6] text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          Messenger
        </a>

        <button
          type="button"
          onClick={() => copyInviteText()}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] hover:border-amber-400 border border-slate-200 dark:border-white/15 text-slate-800 dark:text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Link Copied' : 'Copy Link'}
        </button>

        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <button
            type="button"
            onClick={handleNativeShare}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-500 dark:text-amber-300 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            Share
          </button>
        )}
      </div>

      <div className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#071127] border border-slate-200 dark:border-white/10 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate">
        {inviteUrl}
      </div>
    </div>
  );
};
