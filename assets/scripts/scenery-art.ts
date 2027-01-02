import type { VectorRenderer } from './renderer.ts'
import { BASALT, BELFRY, CARNIVAL, DUNES, GROVE, HARVEST, HIGHLAND, PRESS, SILHOUETTE, WASH,
  type Painting } from './scenery.ts'

// Slow scenery is always behind the fleet. All motion is sampled from the
// expedition clock, with no added particles in the simulation or VFX pools.
const TAU = Math.PI * 2
const BLACK = '#0a101d'

function block(r: VectorRenderer, x: number, y: number, d: number, alpha: number): void {
  const h = d * 0.48
  r.setColor('#4e497d', alpha)
  r.triangle(x-d,y, x,y-h, x,y-3*h)
  r.triangle(x-d,y, x,y-3*h, x-d,y-2*h)
  r.setColor('#332756', alpha)
  r.triangle(x+d,y, x,y-h, x,y-3*h)
  r.triangle(x+d,y, x,y-3*h, x+d,y-2*h)
  r.setColor('#9ccc5a', alpha)
  r.triangle(x-d,y, x,y+h, x+d,y)
  r.triangle(x-d,y, x,y-h, x+d,y)
  r.setColor('#648442', alpha)
  r.setWidth(h*0.54)
  r.segment(x-d,y-h*0.24, x,y-h*1.24)
}

// In the absence of a decoded plate, leave a recognisable panorama behind
// the live atmospheric layer. These silhouettes also work on a vector-only host.
function landscape(r: VectorRenderer, p: Painting, w: number, h: number, time: number, fade: number): void {
  const a = fade * 255
  r.setColor(p.sky, a)
  r.rectFill(-w*0.55, -h*0.55, w*1.1, h*1.1)
  const x = w*0.26, y = h*0.27
  const id = p.id
  if (id === CARNIVAL) {
    r.setColor(p.leading, 165*fade)
    r.setWidth(4)
    r.ring(x,y,129,46)
    r.ring(x,y,106,42)
    for (let i = 0; i < 12; i++) {
      const t = i*TAU/12 + time*0.12
      const dx = Math.cos(t)*127, dy = Math.sin(t)*127
      r.segment(x,y,x+dx,y+dy)
      r.rectFill(x+dx-9,y+dy-16,18,12)
    }
    r.setColor(p.trailing, 160*fade)
    r.triangle(-w*0.55,y-130, -x,y+72, -x+133,y-130)
    r.setColor(p.leading, 158*fade)
    r.triangle(-x+36,y-130, -x,y+72, -x+85,y-130)
    r.triangle(-x-36,y-130, -x,y+72, -x-85,y-130)
  } else if (id === HIGHLAND || id === WASH || id === DUNES) {
    r.setColor(id === WASH ? p.trailing : '#fff1ae', a*0.72)
    r.disc(x*0.62, y, 88, 34)
    for (let j = 0; j < 3; j++) {
      r.setColor(id === HIGHLAND ? '#072f39' : id === DUNES ? '#4b1715' : '#162a39', a*(0.25+j*0.15))
      const n = id === DUNES ? 28 : 9
      let prev = 0
      for (let i = 0; i <= n; i++) {
        const dy = h*(0.2-0.14*j+0.06*Math.sin((id === DUNES ? 0.19 : 2.4)*i+j*1.8))
        if (i > 0) {
          const x0 = w*((i-1)/n-0.5), x1 = w*(i/n-0.5)
          r.triangle(x0,prev, x1,dy, x0,-h*0.52)
          r.triangle(x0,-h*0.52, x1,dy, x1,-h*0.52)
        }
        prev = dy
      }
    }
  } else if (id === BASALT) {
    for (let i = 0; i < 12; i++) {
      block(r, (i%2 ? -1 : 1)*w*(0.32+0.09*(i%3)), (0.43-i*0.073)*h, 44+i%3*11, a*0.74)
    }
  } else if (id === HARVEST) {
    for (let i = 0; i < 12; i++) {
      const y0 = h*(i/12-0.5), bend = Math.sin(i)*w*0.08
      for (let side = -1; side <= 1; side += 2) {
        r.setColor(i%2 ? '#8c582e' : '#757434', a)
        r.rectFill(w*side*0.5,y0, -w*0.24*side+bend,h/12+1)
        r.setColor(p.leading, a*0.55)
        for (let j = 0; j < 6; j++) r.rectFill(w*side*0.5,y0+h*(j+0.2)/72,-w*0.20*side+bend,5)
      }
    }
  } else if (id === BELFRY) {
    r.setWidth(7)
    r.setColor(p.leading, 88*fade)
    r.ring(0,y,146,40)
    for (let i = 0; i < 8; i++) r.ring(71*Math.cos(i*TAU/8),y+71*Math.sin(i*TAU/8),65,16)
    r.setColor(BLACK, 180*fade)
    for (let side = -1; side <= 1; side += 2) {
      r.rectFill(side*w*0.37,-h/2,side*60,h)
      r.triangle(side*w*0.37,h*0.18,side*w*0.37,h*0.5,0,h*0.5)
    }
  } else {
    for (let i = 0; i < 15; i++) {
      const side = i%2 ? -1 : 1
      const sx = side*w*(0.29+(i*0.149)%0.21)
      const top = h*(0.1+0.33*Math.sin(i*1.4))
      r.setColor(id === PRESS && i%3 === 0 ? p.leading : BLACK, (80+i*8)*fade)
      if (id === PRESS) {
        r.triangle(sx,top, side*w*0.5,top-300, side*w*0.5,top+100)
        r.rectFill(sx, -h/2, side*63, h/2+top)
      } else {
        r.setWidth(12+i*1.6)
        r.segment(sx,-h/2,sx+side*28,h/2)
        r.setWidth(4+i*0.7)
        r.segment(sx,top,sx-side*82,top+132)
        r.segment(sx-side*51,top+82,sx-side*47,top+165)
      }
    }
  }
  r.setColor(BLACK, a*0.26)
  r.rectFill(-w*0.55,-h*0.55,w*1.1,h*1.1)
}

function flock(r: VectorRenderer, w: number, h: number, t: number, fade: number, charcoal: boolean): void {
  const flight = (t*0.035) % 1
  const cx = w*(flight*1.65-0.84)
  const cy = h*(0.24+0.064*Math.cos(flight*6))
  for (let j = 0; j < 7; j++) {
    const x = cx - Math.abs(j-3)*21 + 8*Math.sin(j)
    const y = cy + 13*(j-3) + 4*Math.cos(j+flight*8)
    const dy = 7*Math.sin(t*3.9+j*1.73)
    r.setColor(charcoal ? '#11121c' : '#fff9dd', fade*(j%3===0 ? 150 : 93))
    for (let i = -1; i <= 1; i += 2) r.triangle(x,y, x-i*4,y+3, x+i*(10+j%3),y+dy)
  }
}

// A prefix of each distribution covers the whole view. Under load the
// nearest silhouettes survive while the more distant glints disappear.
export function drawScenery(r: VectorRenderer, p: Painting, w: number, h: number, time: number,
  quality: number, fade: number, painted: boolean): void {
  if (fade <= 0) return
  if (!painted) landscape(r, p, w, h, time, fade)
  const id = p.id
  if (id === SILHOUETTE || id === HIGHLAND || id === WASH) {
    flock(r, w, h, time + (id === WASH ? 10 : 7), fade, id !== HIGHLAND)
  }
  if (id === BELFRY || id === GROVE) {
    const sign = id === GROVE ? 1 : -1
    for (let j = 0; j < 4; j++) {
      const x = sign*w*(-0.23+j*0.094+Math.sin(time*0.27+j)*0.02)
      r.setColor(p.leading, (13+3*Math.sin(time+j*4))*fade)
      r.triangle(x,h*0.52,x+sign*(26+j*8),h*0.52,x+sign*w*0.51,-h*0.25)
    }
  }
  const count = quality === 2 ? 54 : quality === 1 ? 32 : 16
  for (let j = 0; j < count; j++) {
    const side = j%2 ? 1 : -1, seed = j*0.618034%1
    const near = j%4 === 0 || j%5 === 1
    const drift = time*(near ? 1.13 : 0.67)
    const phase = drift + j*2.4
    const speed = id === PRESS ? 0.28 : id === BASALT ? 0.026 : 0.055
    const travel = (j*0.381966+drift*speed+0.073) % 1
    const y = h*(0.5-travel)
    const x = side*w*(0.255+0.235*((j*0.4142136)%1)+0.038*Math.sin(phase))
    const a = fade*Math.min(1,travel*9,(1-travel)*9)
    const d = (near ? 5 : 2.3) + seed*3
    if (id === CARNIVAL) {
      r.setColor(j%3 ? p.leading : p.trailing, a*(near ? 119 : 73))
      r.setWidth(1.6+3.5*Math.abs(Math.cos(phase*2)))
      r.segment(x,y,x+Math.sin(phase*2)*d*1.4,y+d)
    } else if (id === GROVE || id === BELFRY) {
      const light = a*(0.53 + 0.47*Math.sin(phase*1.67))
      const dx = x + 14*Math.sin(phase*0.73)
      r.setColor(j%3 || id === BELFRY ? '#ffb454' : p.leading, 126*light)
      if (near && quality && r.isInstanced) r.glowOrb(dx,-y,14+d,0,0.94)
      r.setColor(id === GROVE ? '#ffe890' : p.trailing, light*185)
      r.setWidth(d*0.45)
      r.segment(dx,-y,dx+1.4,-y+d*0.56)
    } else if (id === BASALT) {
      if (j < 9) block(r, x,y,d*3.8,a*136)
      else {
        r.setColor(p.trailing, 64*a)
        r.rectFill(x,y,d*0.68,d*0.68)
      }
    } else if (id === HARVEST) {
      if (near) {
        r.setColor(seed > 0.5 ? '#ff8723' : '#ffce52', a*158)
        r.rectFill(x,y,d,d*0.65)
        r.rectFill(x+side*d*0.55,y+3,d*0.63,d*0.52)
      } else {
        const lx = x*0.43 + 32*Math.sin(j*3)
        r.setColor('#bce5ff', a*(31+25*Math.sin(phase*3)))
        r.rectFill(lx,y,8+d*2,2.4)
        r.rectFill(lx+7,y-4,6,2)
      }
    } else if (id === WASH) {
      const dx = d*Math.cos(phase), dy = d*Math.sin(phase)
      r.setColor(j%3 ? '#a02818' : '#27212b', a*(near ? 169 : 85))
      r.triangle(x+dx,y+dy,x-dx*1.4,y-dy*1.4,x-dy,y+dx)
      r.triangle(x+dy,y-dx,x-dy,y+dx,x+dx*0.2,y+dy*0.2)
    } else if (id === PRESS) {
      const tx = x*0.64, ty = y*0.65 - h*0.08
      r.setColor(j%5 ? '#f11841' : p.trailing, a*(near ? 108 : 53))
      r.triangle(side*w*0.53, y, side*w*0.53,y+d, tx,ty)
    } else {
      const wind = id === DUNES || id === HIGHLAND
      const dx = wind ? Math.cos(phase*1.2)*w*0.12 : 0
      const tail = wind ? d*4.2 : d*0.6
      r.setColor(id === SILHOUETTE ? BLACK : p.leading, a*(near ? 101 : 53))
      r.triangle(x+dx,y, x+dx+tail,y+Math.sin(phase)*5, x+dx+d*0.4,y+d*0.46)
    }
  }
}
