import { mount, type Dish } from './api'
import { dishPhotoPath } from './dish-photo'
export function Brand({ size = 39 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path
        d="M3 25C3 14 12 7 23 7c12 0 20 7 20 18 0 10-8 18-20 18-3 0-6-.5-8.5-1.7L6 44l1.3-8A17 17 0 0 1 3 25Z"
        fill="#6636DC"
      />
      <path
        d="M36 0q2 8 10 10-8 1-10 10-2-9-10-10Q34 8 36 0Z"
        stroke="white"
        strokeWidth="2"
        fill="#ffba32"
      />
      <g fill="white">
        <rect x="15" y="20" width="4.6" height="10" rx="2.3" />
        <rect x="26" y="20" width="4.6" height="10" rx="2.3" />
      </g>
    </svg>
  )
}
export function Bag() {
  return (
    <svg className="bagArt" viewBox="0 0 200 155" fill="none" aria-hidden="true">
      <ellipse cx="101" cy="137" rx="65" ry="7" fill="#EDE6FF" />
      <g transform="rotate(-7 96 91)" strokeLinecap="round" strokeLinejoin="round">
        <path d="M71 61C68 6 115 7 113 58" stroke="#A285F6" strokeWidth="6" />
        <path d="m57 51 83 2 7 77-11 6H59l-11-5Z" fill="#B69AFB" />
        <path d="M57 51h73l3 84-83-3Z" fill="#D9C9FF" />
        <path d="m130 51 11 3 6 76-12-8Z" fill="#AA8AEC" />
        <path d="M76 65C71 11 120 10 117 65" stroke="#7640D9" strokeWidth="6" />
        <circle cx="76" cy="65" r="3" fill="#6935C4" />
        <circle cx="117" cy="65" r="3" fill="#6935C4" />
        <path d="M76 94v5m31-5v5m-23 5q7 10 15 0" stroke="#492679" strokeWidth="4" />
        <path d="M65 103h6m41 0h6" stroke="#F696B1" strokeWidth="5" />
      </g>
      <path
        d="M40 33q2 10 12 12-10 2-12 12-2-10-12-12 10-2 12-12M155 79q2 8 10 10-8 2-10 10-2-8-10-10 8-2 10-10"
        fill="#FFBA35"
      />
      <path d="M151 20q2 13 14 15-12 2-14 15-2-13-14-15 12-2 14-15" fill="#9764F4" />
      <path
        d="m26 81 9 3m-11 7 9-1m118-31 8-6m-3 15 11-2"
        stroke="#C9B0FF"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  )
}
export function DishPhoto({
  dish,
  small = false,
  eager = false,
}: {
  dish: Dish
  small?: boolean
  eager?: boolean
}) {
  return (
    <img
      className={small ? 'dishThumb' : 'dishPhoto'}
      src={mount + dishPhotoPath(dish.name)}
      alt={dish.name}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
    />
  )
}
export function HeroArt() {
  return (
    <div className="heroArt" aria-hidden="true">
      <div className="bowl"></div>
      <svg viewBox="0 0 370 250">
        <path
          d="M67 15q4 18 19 21-15 4-19 21-4-17-19-21 15-3 19-21M341 123q3 14 15 17-12 2-15 17-4-15-16-17 12-3 16-17"
          fill="#fff"
        />
        <path
          d="M35 88q2 11 12 13-10 3-12 13-3-10-12-13 9-2 12-13M310 20q2 12 12 15-10 3-12 14-3-11-13-14 10-3 13-15"
          fill="#ffb52f"
        />
        <path
          d="M64 166q-33-7-36 11c-3 23 27 19 17 2-9-15-42-1-43 27m323-10 10 8m-2-22 14 4"
          stroke="#fff"
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </div>
  )
}
