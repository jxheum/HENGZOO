type IconProps = { size?: number; className?: string };

function Svg({ size = 16, className, children }: IconProps & { children: React.ReactNode }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
        >
            {children}
        </svg>
    );
}

export const IconClose = (p: IconProps) => (
    <Svg {...p}>
        <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </Svg>
);
export const IconDownload = (p: IconProps) => (
    <Svg {...p}>
        <path d="M8 2.5v8M4.75 7.5L8 10.75 11.25 7.5M3 13.5h10" />
    </Svg>
);
export const IconChevron = (p: IconProps & { dir?: "left" | "right" | "down" | "up" }) => {
    const rot = { right: 0, down: 90, left: 180, up: 270 }[p.dir ?? "right"];
    return (
        <Svg {...p}>
            <path d="M6 3.5L10.5 8 6 12.5" transform={`rotate(${rot} 8 8)`} />
        </Svg>
    );
};
export const IconCheck = (p: IconProps) => (
    <Svg {...p}>
        <path d="M3 8.5l3.25 3.25L13 5" />
    </Svg>
);
export const IconMinus = (p: IconProps) => (
    <Svg {...p}>
        <path d="M3.5 8h9" />
    </Svg>
);
export const IconPlus = (p: IconProps) => (
    <Svg {...p}>
        <path d="M3.5 8h9M8 3.5v9" />
    </Svg>
);
export const IconExpand = (p: IconProps) => (
    <Svg {...p}>
        <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9" />
    </Svg>
);
export const IconTrash = (p: IconProps) => (
    <Svg {...p}>
        <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.6 8.5h6.8l.6-8.5M6.75 7v3.5M9.25 7v3.5" />
    </Svg>
);
export const IconCamera = (p: IconProps) => (
    <Svg {...p}>
        <path d="M2 5.5a1 1 0 0 1 1-1h1.6l.9-1.5h5l.9 1.5H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" />
        <circle cx="8" cy="8.4" r="2.3" />
    </Svg>
);
export const IconImage = (p: IconProps) => (
    <Svg {...p}>
        <rect x="2" y="2.75" width="12" height="10.5" rx="2" />
        <circle cx="5.6" cy="6.2" r="1.1" />
        <path d="M2.5 11.5l3.4-3.1 2.4 2.1 2.2-2 3 2.8" />
    </Svg>
);
export const IconSpark = (p: IconProps) => (
    <Svg {...p}>
        <path d="M8 1.75l1.5 4.25L13.75 7.5 9.5 9 8 13.25 6.5 9 2.25 7.5 6.5 6z" />
    </Svg>
);
export const IconBulb = (p: IconProps) => (
    <Svg {...p}>
        <path d="M5.75 10.5c-1.1-.8-1.75-2-1.75-3.4A4 4 0 0 1 8 3a4 4 0 0 1 4 4.1c0 1.400-.65 2.6-1.75 3.400V12h-4.500zM6.500 14h3" />
    </Svg>
);
export const IconTap = (p: IconProps) => (
    <Svg {...p}>
        <path d="M6.5 8.500V3.750a1.150 1.150 0 0 1 2.300 0V7l3 .600a1.500 1.500 0 0 1 1.200 1.700l-.400 2.700a2 2 0 0 1-2 1.750H8.300a2 2 0 0 1-1.600-.800L4 9.750a1.050 1.050 0 0 1 1.600-1.350z" />
    </Svg>
);
export const IconBook = (p: IconProps) => (
    <Svg {...p}>
        <path d="M8 4.250C6.750 3.300 5 3 2.750 3v9c2.250 0 4 .300 5.250 1.250C9.250 12.300 11 12 13.250 12V3C11 3 9.250 3.300 8 4.250zM8 4.250v9" />
    </Svg>
);
export const IconScale = (p: IconProps) => (
    <Svg {...p}>
        <path d="M8 2.500v11M4.500 13.500h7M3 4.500h10M3.750 4.500L2 9a2 2 0 0 0 3.500 0zM12.250 4.500L10.500 9A2 2 0 0 0 14 9z" />
    </Svg>
);
export const IconAlert = (p: IconProps) => (
    <Svg {...p}>
        <path d="M8 5v3.750M8 11.100v.150" />
        <circle cx="8" cy="8" r="6" />
    </Svg>
);
export const IconPencil = (p: IconProps) => (
    <Svg {...p}>
        <path d="M10.750 2.750l2.500 2.500-7.500 7.500-3 .500.500-3zM9.250 4.250l2.500 2.500" />
    </Svg>
);
