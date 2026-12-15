import { Check, Image as ImageIcon, LockKeyhole, Pin, Star } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { ItemIcon } from "@/components/ItemIcon";
import { appName, bytes, fullTime, kindLabel, relativeTime } from "@/lib/format";
import { galleryThumbnails } from "@/lib/thumbnails";
import type { Item } from "@/lib/types";

/** The inline 220px thumbnail paints first. Only visible Gallery images
 * qualify for a larger local preview; overscan is for smooth scrolling,
 * not permission to read every image on a page. */
function ImageTile({ item, large }: { item: Item; large: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [sharp, setSharp] = useState<string>();
  const [badInline, setBadInline] = useState(false);
  const [badSharp, setBadSharp] = useState(false);
  const inline = item.meta.thumb?.startsWith("data:image/") ? item.meta.thumb : undefined;
  const uri = sharp && !badSharp ? sharp : badInline ? undefined : inline;

  useEffect(() => {
    const element = container.current;
    if (!large || !element || typeof IntersectionObserver === "undefined") return;
    // A small original is already fully represented by the inline preview.
    const longest = Math.max(item.meta.width ?? 0, item.meta.height ?? 0);
    if (inline && longest > 0 && longest <= 220) return;

    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (disposed) return;
      if (entry?.isIntersecting) {
        unsubscribe ??= galleryThumbnails.watch(`${item.id}:${item.uuid}`, item.id, setSharp);
      } else {
        unsubscribe?.();
        unsubscribe = undefined;
        setSharp(undefined);
      }
    }, { root: element.closest(".nx-list") });
    observer.observe(element);
    return () => {
      disposed = true;
      observer.disconnect();
      unsubscribe?.();
    };
  }, [large, item.id, item.uuid, item.meta.width, item.meta.height, inline]);

  return (
    <div className="nx-tile-image" ref={container}>
      {uri ? (
        <img
          src={uri}
          alt=""
          decoding="async"
          loading="lazy"
          draggable={false}
          onError={() => uri === sharp && !badSharp ? setBadSharp(true) : setBadInline(true)}
        />
      ) : <ImageIcon aria-hidden />}
    </div>
  );
}

export function HistoryTile({
  item,
  large,
  checked,
  timestamp,
  title,
}: {
  item: Item;
  large: boolean;
  checked: boolean;
  timestamp: number;
  title: ReactNode;
}) {
  const masked = item.sensitive || item.encrypted;
  const code = item.kind === "code" || item.kind === "json";
  const excerpt = !masked && (code || item.kind === "text" || item.kind === "rich");
  const kind = item.kind === "code" && item.meta.language ? item.meta.language : kindLabel(item.kind);
  const source = masked ? "Protected" : item.source_app ? appName(item.source_app) : bytes(item.bytes);

  return (
    <>
      <div className="nx-tile-face">
        {masked ? (
          <LockKeyhole className="size-7" aria-hidden />
        ) : item.kind === "image" ? (
          <ImageTile key={item.uuid} item={item} large={large} />
        ) : item.kind === "color" && item.meta.color ? (
          <span className="nx-tile-color" style={{ backgroundColor: item.meta.color }} />
        ) : excerpt ? (
          <div
            dir={code ? "ltr" : "auto"}
            className={code ? "nx-tile-excerpt font-mono" : "nx-tile-excerpt"}
          >{title}</div>
        ) : (
          <>
            <ItemIcon item={item} size={large ? 48 : 35} />
            {large && item.kind === "link" && item.meta.host && (
              <span className="nx-tile-host truncate">{item.meta.host}</span>
            )}
          </>
        )}
        {(checked || item.pinned || item.favorite) && (
          <div className="nx-tile-marks" aria-hidden>
            {checked && <Check />}
            {item.pinned && <Pin fill="currentColor" />}
            {item.favorite && <Star fill="currentColor" />}
          </div>
        )}
      </div>
      <div className="nx-tile-caption">
        <div className="nx-tile-name truncate" dir="auto">{masked ? "Protected entry" : excerpt ? kind : title}</div>
        <div className="nx-tile-meta">
          <span className="truncate">{source}</span>
          <span title={fullTime(timestamp)}>{relativeTime(timestamp)}</span>
        </div>
      </div>
    </>
  );
}
