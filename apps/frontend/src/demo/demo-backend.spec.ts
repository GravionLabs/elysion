import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { firstVisit } from './backend/seed';
import { MemoryDocuments } from './backend/testing';
import { DEMO_DOCUMENTS, DEMO_STORE, demoBackend } from './demo-backend';
import { MemoryStore } from './store/memory-store';

describe('demoBackend', () => {
  let http: HttpClient;
  let network: HttpTestingController;
  let store: MemoryStore;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    store = new MemoryStore(() => firstVisit(new Date()));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([demoBackend])),
        provideHttpClientTesting(),
        { provide: DEMO_STORE, useValue: store },
        { provide: DEMO_DOCUMENTS, useClass: MemoryDocuments },
      ],
    });
    http = TestBed.inject(HttpClient);
    network = TestBed.inject(HttpTestingController);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    network.verify();
    error.mockRestore();
  });

  it('answers a call of the API without the network', async () => {
    const created = await firstValueFrom(http.post('/api/boards', { name: 'Mine' }));

    expect(created).toMatchObject({ name: 'Mine' });
    expect(await firstValueFrom(http.get('/api/boards'))).toHaveLength(5);
  });

  it('names the example boards in the language of the running copy', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([demoBackend])),
        { provide: DEMO_STORE, useValue: store },
        { provide: DEMO_DOCUMENTS, useClass: MemoryDocuments },
        { provide: LOCALE_ID, useValue: 'de' },
      ],
    });

    expect(await firstValueFrom(TestBed.inject(HttpClient).get('/api/boards'))).toContainEqual(
      expect.objectContaining({ name: 'Segelboot-Retrospektive' }),
    );
  });

  it('passes the parameters of a call on', async () => {
    const templates = http.get('/api/templates', { params: { language: 'de' } });

    expect(await firstValueFrom(templates)).toContainEqual(
      expect.objectContaining({ name: 'Segelboot-Retrospektive' }),
    );
  });

  it('turns a refusal into the error the app knows from the BFF', async () => {
    await expect(firstValueFrom(http.post('/api/boards', { name: '' }))).rejects.toMatchObject({
      status: 400,
      error: { message: 'The name must be between 1 and 120 characters.' },
    });
  });

  it('logs an unknown call without its query and keeps it from the network', async () => {
    const call = http.get('/api/tokens?query=secret', { params: { more: 'secret' } });

    await expect(firstValueFrom(call)).rejects.toMatchObject({ status: 501 });
    expect(error).toHaveBeenCalledExactlyOnceWith('demo-backend: no route for GET /api/tokens');
  });

  it('answers with an error when the change cannot be saved', async () => {
    vi.spyOn(store, 'transaction').mockRejectedValueOnce(new Error('full'));

    await expect(firstValueFrom(http.post('/api/boards', { name: 'Mine' }))).rejects.toMatchObject({
      status: 500,
    });
  });

  it('leaves other addresses alone', () => {
    http.get('/apiary').subscribe();

    network.expectOne('/apiary').flush(null);
    expect(error).not.toHaveBeenCalled();
  });
});
