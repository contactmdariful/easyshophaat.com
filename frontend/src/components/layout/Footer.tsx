import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Facebook, Instagram, MapPin, MessageCircle, Music2, Phone, User, Youtube } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSiteInfo } from '@/hooks/useSettings';
import { useFooterSettings, useFooterLinks } from '@/hooks/useFooterSettings';
import { useCategoryTree } from '@/hooks/useCategoryTree';
import { parseFooterDesign } from '@/lib/footerDesign';
import { getOptimizedImageUrl } from '@/lib/imageUtils';
import { cn } from '@/lib/utils';

type FooterLinkRow = { title: string; url: string };

const FALLBACK_GROUPS: [string, FooterLinkRow[]][] = [
  ['Quick Links', [
    { title: 'Shop', url: '/shop' },
    { title: 'About Us', url: '/about' },
    { title: 'Contact Us', url: '/contact' },
    { title: 'Track Order', url: '/track-order' },
    { title: 'My Account', url: '/account' },
  ]],
  ['Policies', [
    { title: 'Shipping Policy', url: '/shipping-policy' },
    { title: 'Return Policy', url: '/return-policy' },
    { title: 'Privacy Policy', url: '/privacy-policy' },
    { title: 'Terms & Conditions', url: '/terms-conditions' },
  ]],
];

const DEFAULT_PAYMENTS = ['Cash on Delivery', 'bKash', 'Nagad', 'Rocket', 'Visa', 'Mastercard'];

const FooterAnchor = ({ link, className }: { link: FooterLinkRow; className: string }) =>
  link.url.startsWith('/')
    ? <Link to={link.url} className={className}>{link.title}</Link>
    : <a href={link.url} target="_blank" rel="noopener noreferrer" className={className}>{link.title}</a>;

const Footer = () => {
  const { t } = useLanguage();
  const { data: siteInfo } = useSiteInfo();
  const { data: footerSettings } = useFooterSettings();
  const { data: footerLinks } = useFooterLinks();
  const { data: categoryTree } = useCategoryTree();
  const d = useMemo(() => parseFooterDesign(footerSettings?.design), [footerSettings?.design]);

  // Link groups come from Admin → Content → Footer Links. "Policies" goes to the small row at the bottom.
  const groups = useMemo<[string, FooterLinkRow[]][]>(() => {
    if (!footerLinks || footerLinks.length === 0) return FALLBACK_GROUPS;
    const map = new Map<string, FooterLinkRow[]>();
    for (const l of footerLinks) map.set(l.group_name_en, [...(map.get(l.group_name_en) || []), { title: l.title_en, url: l.url }]);
    return [...map.entries()];
  }, [footerLinks]);
  const policyLinks = groups.filter(([g]) => /polic/i.test(g)).flatMap(([, l]) => l);
  const mainLinks = groups.filter(([g]) => !/polic/i.test(g)).flatMap(([, l]) => l);

  const siteName = siteInfo?.name_en || 'EasyShopHaat.com';
  const info = siteInfo as (typeof siteInfo & { footer_logo_url?: string; header_logo_url?: string; footer_logo_height?: number }) | undefined;
  const lightLogo = info?.header_logo_url || info?.logo_url || info?.footer_logo_url;
  const darkLogo = info?.footer_logo_url;
  const logoHeight = info?.footer_logo_height || 36;
  const about = footerSettings?.about_text_en || 'Your trusted online shopping destination.';
  const copyright = footerSettings?.copyright_text_en || `© ${new Date().getFullYear()} ${siteName}. ${t('footer.rights')}.`;

  const phone = d.showContact ? footerSettings?.contact_phone || siteInfo?.phone : '';
  const email = d.showContact ? footerSettings?.contact_email || siteInfo?.email : '';
  const address = d.showContact ? footerSettings?.contact_address || siteInfo?.address : '';
  const whatsapp = footerSettings?.whatsapp_number
    ? `https://wa.me/${footerSettings.whatsapp_number}${footerSettings.whatsapp_message ? `?text=${encodeURIComponent(footerSettings.whatsapp_message)}` : ''}`
    : null;
  const socials = d.showSocial ? [
    { label: 'Facebook', href: footerSettings?.facebook_url, icon: Facebook },
    { label: 'YouTube', href: footerSettings?.youtube_url, icon: Youtube },
    { label: 'Instagram', href: footerSettings?.instagram_url, icon: Instagram },
    { label: 'TikTok', href: footerSettings?.tiktok_url, icon: Music2 },
    { label: 'WhatsApp', href: whatsapp, icon: MessageCircle },
  ].filter((s) => !!s.href) : [];

  const payImage = footerSettings?.payment_image_url;
  const typed = (footerSettings?.payment_methods || '').split(',').map((s) => s.trim()).filter(Boolean);
  const payments = typed.length ? typed : DEFAULT_PAYMENTS;

  const brand = (dark: boolean) => {
    const src = dark ? darkLogo || lightLogo : lightLogo;
    return (
      <Link to="/" className="inline-block">
        {src ? (
          <img src={getOptimizedImageUrl(src, 240, 80)} alt={siteName} width={240} height={67} loading="lazy" decoding="async"
            style={{ height: `${logoHeight}px` }} className={cn('w-auto max-w-[240px] object-contain', dark && !darkLogo && 'brightness-0 invert')} />
        ) : dark ? (
          <span className="text-[22px] font-extrabold tracking-tight">{siteName}</span>
        ) : (
          <span className="text-3xl font-extrabold tracking-tight text-secondary">
            {siteName.endsWith('.com') ? <>{siteName.slice(0, -4)}<span className="text-primary">.com</span></> : siteName}
          </span>
        )}
      </Link>
    );
  };

  const paymentRow = d.showPayment && (payImage ? (
    <img src={payImage} alt="Accepted payment methods" loading="lazy" decoding="async"
      className="h-[var(--hm)] w-auto max-w-full rounded-md bg-white object-contain px-2 md:h-[var(--h)]"
      style={{ '--h': `${d.payImgH}px`, '--hm': `${d.payImgHM}px` } as React.CSSProperties} />
  ) : (
    <ul aria-label="Accepted payment methods" className="flex flex-wrap gap-1.5 md:gap-2">
      {payments.map((p) => <li key={p} className="rounded-md bg-white px-[11px] py-[5px] text-xs font-bold text-secondary">{p}</li>)}
    </ul>
  ));

  const cookie = d.cookieLabel && (
    <Link to="/privacy/advertising" className="underline-offset-4 opacity-90 hover:underline">{d.cookieLabel}</Link>
  );

  const card = (icon: React.ReactNode, label: string, body: React.ReactNode) => (
    <div className="flex min-w-0 flex-1 basis-[260px] items-center gap-3.5 rounded-[14px] border border-primary/20 bg-primary/5 p-[18px]">
      <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">{icon}</span>
      <span className="min-w-0"><span className="block text-xs text-muted-foreground">{label}</span><span className="block break-words text-[15px] font-bold">{body}</span></span>
    </div>
  );

  const mobileGroups: [string, FooterLinkRow[]][] = [
    ['Shop', [...(categoryTree || []).map((c) => ({ title: c.name_en, url: `/category/${c.slug}` })), { title: 'All Products', url: '/shop' }]],
    ...groups,
  ];

  return (
    <footer className="mt-9">
      {/* Tablet and desktop: white, centred */}
      <div className="hidden border-t-[5px] border-primary bg-background text-foreground md:block">
        <div className="container mx-auto px-6 pb-7 pt-9 text-center lg:px-8">
          {brand(false)}
          <p className="mb-[18px] mt-2 text-sm text-muted-foreground">{about}</p>
          <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-7 gap-y-2">
            {mainLinks.map((l) => <FooterAnchor key={l.title + l.url} link={l} className="text-[15px] font-semibold transition-colors hover:text-primary" />)}
          </nav>
        </div>
        {(phone || email || address || socials.length > 0) && (
          <div className="container mx-auto flex flex-wrap gap-4 px-6 pb-7 lg:px-8">
            {(phone || email) && card(<Phone className="h-[22px] w-[22px]" />, phone ? 'Call us' : 'Email us', <>
              {phone && <a href={`tel:${phone}`} className="block hover:text-primary">{phone}</a>}
              {email && <a href={`mailto:${email}`} className={cn('block break-all hover:text-primary', phone && 'text-xs font-medium text-muted-foreground')}>{email}</a>}
            </>)}
            {address && card(<MapPin className="h-[22px] w-[22px]" />, 'Address', address)}
            {socials.length > 0 && card(<User className="h-[22px] w-[22px]" />, 'Follow us', (
              <span className="flex flex-wrap gap-x-2">
                {socials.map((s, i) => <span key={s.label}>{i > 0 && <span aria-hidden className="mr-2">·</span>}<a href={s.href!} target="_blank" rel="noopener noreferrer" className="hover:text-primary">{s.label}</a></span>)}
              </span>
            ))}
          </div>
        )}
        {policyLinks.length > 0 && (
          <div className="border-t border-border">
            <div className="container mx-auto flex flex-wrap justify-center gap-x-6 gap-y-1 px-6 py-3.5 text-[13px] lg:px-8">
              {policyLinks.map((l) => <FooterAnchor key={l.title + l.url} link={l} className="text-muted-foreground transition-colors hover:text-primary" />)}
            </div>
          </div>
        )}
        <div className="bg-primary pb-20 text-primary-foreground lg:pb-0">
          <div className="container mx-auto flex flex-wrap items-center justify-between gap-4 px-6 py-3.5 lg:px-8">
            <p className="text-[13px]">{copyright}{cookie && <> <span className="mx-1 opacity-60">·</span>{cookie}</>}</p>
            {paymentRow}
          </div>
        </div>
      </div>

      {/* Phone: main colour, one call button and foldable link lists */}
      <div className="bg-primary text-primary-foreground md:hidden">
        <div className="px-[18px] py-6">
          {brand(true)}
          <p className="mb-4 mt-2 text-[13px]">{about}</p>
          {phone && (
            <a href={`tel:${phone}`} className="mb-2.5 flex h-[50px] items-center justify-center gap-2.5 rounded-full bg-white text-lg font-extrabold text-primary">
              <Phone className="h-5 w-5" />{phone}
            </a>
          )}
          {mobileGroups.map(([name, links]) => (
            <details key={name} className="group border-b border-white/30">
              <summary className="flex h-12 cursor-pointer list-none items-center justify-between font-bold [&::-webkit-details-marker]:hidden">
                {name}<ChevronDown className="h-[18px] w-[18px] transition-transform group-open:rotate-180" />
              </summary>
              <ul className="pb-2">
                {links.map((l) => <li key={l.title + l.url}><FooterAnchor link={l} className="block py-2 text-sm" /></li>)}
              </ul>
            </details>
          ))}
          {(email || address) && (
            <div className="mt-4 space-y-1 text-[13px]">
              {email && <a href={`mailto:${email}`} className="block break-all">{email}</a>}
              {address && <p>{address}</p>}
            </div>
          )}
          {socials.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2.5">
              {socials.map((s) => (
                <a key={s.label} href={s.href!} target="_blank" rel="noopener noreferrer" aria-label={s.label} className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-primary">
                  <s.icon className="h-[18px] w-[18px]" />
                </a>
              ))}
            </div>
          )}
        </div>
        <div className="bg-secondary px-[18px] pb-24 pt-4 text-secondary-foreground">
          {paymentRow}
          <p className="mt-2.5 text-xs">{copyright}</p>
          {cookie && <p className="mt-1 text-xs">{cookie}</p>}
        </div>
      </div>
    </footer>
  );
};

export default Footer;
