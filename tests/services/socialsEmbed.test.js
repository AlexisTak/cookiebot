const { buildSocialEmbed, truncate } = require('../../src/services/socialsEmbed');

describe('truncate', () => {
    test('returns input when shorter than max', () => {
        expect(truncate('hello', 10)).toBe('hello');
    });

    test('truncates with ellipsis when longer than max', () => {
        expect(truncate('hello world', 5)).toBe('hello…');
    });

    test('returns input when exactly at max', () => {
        expect(truncate('hello', 5)).toBe('hello');
    });
});

describe('buildSocialEmbed', () => {
    const post = {
        id: '123',
        title: 'My new video',
        webpage_url: 'https://www.tiktok.com/@user/video/123',
        thumbnail: 'https://example.com/thumb.jpg',
        timestamp: 1700000000,
    };

    test('builds a TikTok embed with author and link', () => {
        const account = { platform: 'tiktok', username: 'psg' };
        const embed = buildSocialEmbed(post, account);
        expect(embed.data.title).toBe('My new video');
        expect(embed.data.url).toBe('https://www.tiktok.com/@user/video/123');
        expect(embed.data.footer.text).toBe('TikTok');
    });

    test('builds an Instagram embed', () => {
        const account = { platform: 'instagram', username: 'nasa' };
        const embed = buildSocialEmbed(post, account);
        expect(embed.data.footer.text).toBe('Instagram');
    });

    test('truncates long title to 80 chars', () => {
        const longPost = { ...post, title: 'a'.repeat(200) };
        const account = { platform: 'tiktok', username: 'x' };
        const embed = buildSocialEmbed(longPost, account);
        expect(embed.data.title.length).toBe(80);
        expect(embed.data.title.endsWith('…')).toBe(true);
    });

    test('truncates long description to 1024 chars', () => {
        const longPost = { ...post, title: 'short', description: 'b'.repeat(2000) };
        const account = { platform: 'instagram', username: 'x' };
        const embed = buildSocialEmbed(longPost, account);
        expect(embed.data.description.length).toBe(1024);
        expect(embed.data.description.endsWith('…')).toBe(true);
    });
});
