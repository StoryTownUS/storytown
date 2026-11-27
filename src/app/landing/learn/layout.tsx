import '@/styles/landing.css';
import '@/styles/public-pages.css';
import '../faq/faq.css';
import './learn.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';
import LearnBar from './LearnBar';

// Shell for every /learn page: site nav, the Learn sub-bar (tabs + search), then the page, then the footer.
export default function LearnLayout({ children }: { children: React.ReactNode }) {
    return (
        <main className="landing-page">
            <div className="landing-ambient ambient--letter" />
            <div className="landing-grid" />
            <div className="landing-vignette" />
            <PublicNav />
            <div className="landing-content">
                <LearnBar />
                {children}
                <PublicFooter />
            </div>
        </main>
    );
}
