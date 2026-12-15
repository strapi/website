import { GoogleTagManager } from "@next/third-parties/google"
import Script from "next/script"

import { env } from "@/env.mjs"
import { isProduction } from "@/lib/general-helpers"

import { ConsentGate } from "./consent/ConsentGate"
import { ConsentWithdrawalReload } from "./consent/ConsentWithdrawalReload"
import { KapaWidget } from "./KapaWidget"
import { LoadAfterIdle } from "./LoadAfterIdle"

export function TrackingScriptWrapper({
  id,
  scriptContent,
  scriptOptions,
  ignoreInDevelopment = true,
}: {
  scriptContent: string
  id: string
  scriptOptions: Exclude<
    React.ComponentProps<typeof Script>,
    "id" | "dangerouslySetInnerHTML"
  >
  ignoreInDevelopment?: boolean
}) {
  if (ignoreInDevelopment && !isProduction()) {
    return null
  }

  return (
    <Script
      id={id}
      dangerouslySetInnerHTML={{ __html: scriptContent }}
      {...scriptOptions}
    />
  )
}

/**
 * First Touch visitor tracking — contact-sales page only.
 * Visitor identification, so it needs marketing consent.
 */
export function FirstTouchScript() {
  if (!isProduction()) {
    return null
  }

  return (
    <ConsentGate categories={["marketing"]}>
      <Script id="first-touch-loader" strategy="afterInteractive">
        {`(function() {
            var el = document.createElement('script');
            el.id = 'first-touch-script';
            el.src = 'https://app.firsttouch.ai/first-touch-web-visitors.js?id=FnSDSSTRoP0kUnJxtFolacgwZsMGdvYI&customer_id=2469c089-4669-4998-adce-a83c337d7ae5';
            el.async = true;
            document.head.appendChild(el);
          })();`}
      </Script>
    </ConsentGate>
  )
}

export function TrackingScripts() {
  if (!isProduction()) {
    return null
  }

  return (
    <>
      {/*
        Manual blocking mode: Cookiebot's auto-blocking needs uc.js to be the
        first synchronous script in <head>, which `next/script` can't
        guarantee in the App Router, so it never blocked anything. Every
        non-essential script below is gated explicitly with <ConsentGate>.
        Google tags rely on Consent Mode (defaults set in the GTM container,
        updates pushed by Cookiebot).
      */}
      {env.COOKIEBOT_ID && (
        <>
          <Script
            id="Cookiebot"
            src="https://consent.cookiebot.com/uc.js"
            data-cbid={env.COOKIEBOT_ID}
            data-blockingmode="manual"
            strategy="afterInteractive"
          />
          <ConsentWithdrawalReload />
        </>
      )}

      {env.GTM_ID && <GoogleTagManager gtmId={env.GTM_ID} />}

      {/* HubSpot also injects the Facebook pixel and Amplitude */}
      {env.HUBSPOT_PORTAL_ID && (
        <ConsentGate categories={["statistics", "marketing"]}>
          <LoadAfterIdle delayMs={1000}>
            <Script
              id="hs-script-loader"
              src={`//js.hs-scripts.com/${env.HUBSPOT_PORTAL_ID}.js`}
              strategy="afterInteractive"
            />
          </LoadAfterIdle>
        </ConsentGate>
      )}

      {env.HOTJAR_ID && (
        <ConsentGate categories={["statistics"]}>
          <LoadAfterIdle delayMs={1000}>
            <Script id="hotjar" strategy="afterInteractive">
              {`(function(h,o,t,j,a,r){
                h.hj=h.hj||function(){(h.hj.q=h.hj.q||[]).push(arguments)};
                h._hjSettings={hjid:${env.HOTJAR_ID},hjsv:6};
                a=o.getElementsByTagName('head')[0];
                r=o.createElement('script');r.async=1;
                r.src=t+h._hjSettings.hjid+j+h._hjSettings.hjsv;
                a.appendChild(r);
            })(window,document,'https://static.hotjar.com/c/hotjar-','.js?sv=');`}
            </Script>
          </LoadAfterIdle>
        </ConsentGate>
      )}

      {env.KAPA_WEBSITE_ID && <KapaWidget websiteId={env.KAPA_WEBSITE_ID} />}

      {/* Global button click tracking via data-slot attribute (requires GTM) */}
      {env.GTM_ID && (
        <Script id="button-click-tracking" strategy="afterInteractive">
          {`document.addEventListener('click',function(e){
              var target=e.target;
              if(!(target instanceof Element)){return;}
              var btn=target.closest('[data-slot="button"]');
              if(btn&&btn.textContent){
                window.dataLayer=window.dataLayer||[];
                window.dataLayer.push({event:'button_click',button_text:btn.textContent});
              }
            });`}
        </Script>
      )}
    </>
  )
}
