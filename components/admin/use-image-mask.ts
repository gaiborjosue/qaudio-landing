"use client"

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react"

type Point = { x: number; y: number }
type Brush = "paint" | "erase"
type Stroke = { brush: Brush; diameter: number; points: Point[] }

function mark(
  context: CanvasRenderingContext2D,
  { brush, diameter }: Stroke,
  start: Point,
  end?: Point
) {
  context.globalCompositeOperation = brush === "erase" ? "destination-out" : "source-over"
  context.beginPath()
  if (end) {
    context.lineCap = "round"
    context.lineWidth = diameter
    context.strokeStyle = "#fff"
    context.moveTo(start.x, start.y)
    context.lineTo(end.x, end.y)
    context.stroke()
  } else {
    context.fillStyle = "#fff"
    context.arc(start.x, start.y, diameter / 2, 0, Math.PI * 2)
    context.fill()
  }
}

export function useImageMask(width: number, height: number, disabled: boolean) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const cursor = useRef<HTMLSpanElement>(null)
  const position = useRef<Point>(null)
  const history = useRef<Stroke[]>([])
  const active = useRef<{ pointer: number; stroke: Stroke }>(null)
  const [brush, setBrush] = useState<Brush>("paint")
  const [size, setSize] = useState(8)
  const [painted, setPainted] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const diameter = (size / 100) * Math.min(width, height)

  const context = () => canvas.current?.getContext("2d", { willReadFrequently: true })

  const showCursor = ({ x, y }: Point) => {
    const left = Math.max(0, Math.min(width, x))
    const top = Math.max(0, Math.min(height, y))
    position.current = { x: left, y: top }
    const element = cursor.current
    if (!element) return
    element.style.left = `${(left / width) * 100}%`
    element.style.top = `${(top / height) * 100}%`
    element.setAttribute("data-visible", "")
  }
  const hideCursor = () => cursor.current?.removeAttribute("data-visible")

  const startPosition = () => position.current ?? { x: width / 2, y: height / 2 }
  const pointerPosition = ({ currentTarget, clientX, clientY }: PointerEvent<HTMLElement>) => {
    const rect = currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      x: ((clientX - rect.left) / rect.width) * width,
      y: ((clientY - rect.top) / rect.height) * height,
    }
  }

  const refreshPainted = (ctx: CanvasRenderingContext2D) => {
    const pixels = ctx.getImageData(0, 0, width, height).data
    let visible = false
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] >= 128) {
        visible = true
        break
      }
    }
    setPainted(visible)
    setCanUndo(history.current.length > 0)
  }
  const redraw = () => {
    const ctx = context()
    if (!ctx) return
    ctx.clearRect(0, 0, width, height)
    for (const stroke of history.current) {
      mark(ctx, stroke, stroke.points[0])
      for (let i = 1; i < stroke.points.length; i++)
        mark(ctx, stroke, stroke.points[i - 1], stroke.points[i])
    }
    refreshPainted(ctx)
  }
  const commit = (ctx: CanvasRenderingContext2D, stroke: Stroke) => {
    history.current.push(stroke)
    if (stroke.brush === "paint") {
      setPainted(true)
      setCanUndo(true)
    } else refreshPainted(ctx)
  }
  const extend = (ctx: CanvasRenderingContext2D, stroke: Stroke, point: Point) => {
    const last = stroke.points[stroke.points.length - 1]
    if (Math.hypot(point.x - last.x, point.y - last.y) < 1) return
    mark(ctx, stroke, last, point)
    stroke.points.push(point)
  }
  const cancelPointer = (event: PointerEvent<HTMLElement>) => {
    if (active.current?.pointer !== event.pointerId) return
    active.current = null
    hideCursor()
    redraw()
  }

  return {
    canvas,
    cursor,
    cursorStyle: {
      width: `${(diameter / width) * 100}%`,
      height: `${(diameter / height) * 100}%`,
    },
    brush,
    setBrush,
    size,
    setSize,
    painted,
    canUndo,
    undo: () => {
      active.current = null
      history.current.pop()
      redraw()
    },
    clear: () => {
      active.current = null
      history.current = []
      redraw()
    },
    toBlob: () =>
      new Promise<Blob | null>((resolve) => {
        const element = canvas.current
        if (element && !active.current) element.toBlob(resolve)
        else resolve(null)
      }),
    drawing: {
      onFocus: () => showCursor(startPosition()),
      onBlur: hideCursor,
      onPointerLeave: hideCursor,
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (disabled || !event.isPrimary || event.button !== 0 || active.current) return
        const point = pointerPosition(event)
        const ctx = context()
        if (!ctx || !point) return
        const stroke = { brush, diameter, points: [point] }
        active.current = { pointer: event.pointerId, stroke }
        event.currentTarget.setPointerCapture(event.pointerId)
        if (event.pointerType !== "touch") showCursor(point)
        mark(ctx, stroke, point)
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (disabled || !event.isPrimary) return
        const point = pointerPosition(event)
        if (!point) return
        if (event.pointerType !== "touch") showCursor(point)
        const drawing = active.current
        if (drawing?.pointer !== event.pointerId) return
        const ctx = context()
        if (ctx) extend(ctx, drawing.stroke, point)
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const drawing = active.current
        if (drawing?.pointer !== event.pointerId) return
        if (disabled) return cancelPointer(event)
        const ctx = context()
        active.current = null
        if (!ctx) return
        const point = pointerPosition(event)
        if (point) extend(ctx, drawing.stroke, point)
        commit(ctx, drawing.stroke)
      },
      onPointerCancel: cancelPointer,
      onLostPointerCapture: cancelPointer,
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        if (disabled || active.current || event.altKey || event.ctrlKey || event.metaKey) return
        const { x, y } = startPosition()
        const step = event.shiftKey ? 1 : Math.max(4, diameter / 3)
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          const ctx = context()
          if (!ctx || event.repeat) return
          const point = { x, y }
          const stroke = { brush, diameter, points: [point] }
          mark(ctx, stroke, point)
          commit(ctx, stroke)
          showCursor(point)
          return
        }
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
        if (!dx && !dy) return
        event.preventDefault()
        showCursor({ x: x + dx, y: y + dy })
      },
    },
  }
}
