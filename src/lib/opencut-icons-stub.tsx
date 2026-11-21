// Stub for @opencut/ui/icons — these are OpenCut-branded icons
// Replace with actual icons or remove usage as needed

const stubIcon = (name: string) => {
    const Icon = ({ className, size = 20 }: { className?: string; size?: number }) => (
        <svg className={className} width={size} height={size} viewBox="0 0 20 20" fill="currentColor">
            <rect width="20" height="20" rx="4" opacity="0.3" />
        </svg>
    );
    Icon.displayName = name;
    return Icon;
};

export const OcDataBuddyIcon = stubIcon("OcDataBuddyIcon");
export const OcMarbleIcon = stubIcon("OcMarbleIcon");
export const OcVideoIcon = stubIcon("OcVideoIcon");
export const OcCheckerboardIcon = stubIcon("OcCheckerboardIcon");
export const OcTextHeightIcon = stubIcon("OcTextHeightIcon");
export const OcTextWidthIcon = stubIcon("OcTextWidthIcon");
export const OcSocialIcon = stubIcon("OcSocialIcon");
export const OcSlidersVerticalIcon = stubIcon("OcSlidersVerticalIcon");
