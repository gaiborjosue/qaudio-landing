"use client"

import { AsciiWake } from "@/components/ascii-wake"
import styles from "./admin.module.css"

export function ImageWorkPlaceholder({
  width = 0,
  height = 0,
  label,
  percent,
}: {
  width?: number
  height?: number
  label: string
  percent?: number
}) {
  return (
    <div
      className={styles.imageWork}
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
    >
      {width >= 9 && height >= 9 && (
        <div className={styles.imageWorkWake}>
          <AsciiWake
            width={width}
            height={height}
            size={9}
            shape="field"
            decorative
          />
        </div>
      )}
      <span className={styles.imageWorkLabel} aria-hidden="true">
        {percent === undefined ? `${label}…` : `${percent}%`}
      </span>
    </div>
  )
}
